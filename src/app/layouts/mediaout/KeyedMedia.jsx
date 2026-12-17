import { useEffect, useRef, useState } from "react";
import { useMediaSync } from "./useMediaSync";

const VERT = `
attribute vec2 aPos;
varying vec2 vPos;
void main() {
  vPos = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec2 vPos;
uniform sampler2D uTex;
uniform vec4 uRect;    // video image rect in canvas-normalized coords
uniform vec3 uKey;     // key color 0..1
uniform float uSim;    // tolerance distance
uniform float uSoft;   // edge softness
uniform float uSpill;  // despill amount 0..1
uniform float uKeyOn;  // 1 = chroma key active, 0 = passthrough
uniform float uSharpen; // 0..1 unsharp mask amount
uniform vec2 uTexel;   // 1/texture size for neighbor taps

void main() {
  vec2 p = vPos;
  if (p.x < uRect.x || p.x > uRect.z || p.y < uRect.y || p.y > uRect.w) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec2 uv = (p - uRect.xy) / max(uRect.zw - uRect.xy, vec2(1e-5));
  vec3 c = texture2D(uTex, uv).rgb;
  if (uSharpen > 0.001) {
    vec3 nb = texture2D(uTex, uv + vec2(uTexel.x, 0.0)).rgb
            + texture2D(uTex, uv - vec2(uTexel.x, 0.0)).rgb
            + texture2D(uTex, uv + vec2(0.0, uTexel.y)).rgb
            + texture2D(uTex, uv - vec2(0.0, uTexel.y)).rgb;
    c += uSharpen * (c - nb * 0.25) * 1.5;
  }
  float d = distance(c, uKey);
  float keyed = smoothstep(uSim, uSim + max(uSoft, 0.004), d);
  float a = uKeyOn > 0.5 ? keyed : 1.0;
  // despill: ease semi-keyed edge pixels toward luminance to kill fringing
  float spill = uKeyOn > 0.5 ? clamp(uSpill * (1.0 - keyed), 0.0, 1.0) * 0.75 : 0.0;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, vec3(lum), spill);
  gl_FragColor = vec4(c, a);
}`;

function hexToRgb01(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return [0, 1, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/**
 * object-fit rect (canvas-normalized) for the media inside the canvas.
 * cover/contain may produce rects outside [0,1] — the shader's uv math
 * handles both center-crop (cover) and letterbox transparency (contain).
 */
function fitRect(vw, vh, cw, ch, fit) {
  if (fit === "stretch" || !vw || !vh || !cw || !ch) return [0, 0, 1, 1];
  const s = fit === "contain" ? Math.min(cw / vw, ch / vh) : Math.max(cw / vw, ch / vh);
  const fx = (vw * s) / cw;
  const fy = (vh * s) / ch;
  return [(1 - fx) / 2, (1 - fy) / 2, (1 + fx) / 2, (1 + fy) / 2];
}

const FRAME_MS = 1000 / 30; // ~30fps cap — halves GPU cost on weak hardware

/**
 * GPU media path: the <img>/<video> stays mounted offscreen (so playback
 * sync + decode keep working) and a WebGL canvas shows the result — chroma
 * keying (shot.chromaKey) and/or unsharp-mask sharpen (shot.sharpen) in one
 * pass. Mounted only while one of those is active — zero cost otherwise.
 * kind: "image" | "video" | "camera" (camera passes `stream` instead of src).
 */
export default function KeyedMedia({ layer, src, stream, kind, fit, style, className }) {
  const mediaRef = useRef(null);
  const canvasRef = useRef(null);
  const [glFailed, setGlFailed] = useState(false);
  const dirtyRef = useRef(true); // redraw-once flag for static images / paused video
  const drewRef = useRef(false);

  // Playback clock sync only applies to real video shots.
  useMediaSync(mediaRef, kind === "video" ? layer : null);

  // Latest params read by the draw loop without re-creating GL state.
  const paramsRef = useRef({ fit, chroma: layer.chromaKey, sharpen: layer.sharpen });
  useEffect(() => {
    paramsRef.current = { fit, chroma: layer.chromaKey, sharpen: layer.sharpen };
    dirtyRef.current = true;
  }, [fit, layer.chromaKey, layer.sharpen]);

  useEffect(() => {
    const el = mediaRef.current;
    if (el && stream) {
      el.srcObject = stream;
      el.play?.().catch(() => {});
    }
  }, [stream, glFailed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", {
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      antialias: false,
    });
    if (!gl) {
      setGlFailed(true);
      return;
    }
    // DOM-sourced textures upload top-row-first; flip so the canvas shows
    // the media upright (otherwise it renders upside down / "rotated").
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) {
      setGlFailed(true);
      return;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setGlFailed(true);
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uTex = gl.getUniformLocation(prog, "uTex");
    const uRect = gl.getUniformLocation(prog, "uRect");
    const uKey = gl.getUniformLocation(prog, "uKey");
    const uSim = gl.getUniformLocation(prog, "uSim");
    const uSoft = gl.getUniformLocation(prog, "uSoft");
    const uSpill = gl.getUniformLocation(prog, "uSpill");
    const uKeyOn = gl.getUniformLocation(prog, "uKeyOn");
    const uSharpen = gl.getUniformLocation(prog, "uSharpen");
    const uTexel = gl.getUniformLocation(prog, "uTexel");
    gl.uniform1i(uTex, 0);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        dirtyRef.current = true;
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    let raf = 0;
    let last = 0;
    let disposed = false;

    const draw = (t) => {
      if (disposed || !canvas.isConnected) return; // stop when unmounted/fallback
      raf = requestAnimationFrame(draw);
      if (t - last < FRAME_MS) return;
      last = t;
      resize();
      const el = mediaRef.current;
      if (!el) return;
      const vw = kind === "image" ? el.naturalWidth : el.videoWidth;
      const vh = kind === "image" ? el.naturalHeight : el.videoHeight;
      if (!vw || !vh) return;
      if (kind === "video" && el.readyState < 2) return;
      // Skip redundant uploads: static image until dirty, paused video until
      // the next play/seek — the canvas keeps its last presented frame.
      const moving = kind === "image" ? dirtyRef.current : !(el.paused || el.ended);
      if (!drewRef.current || moving || dirtyRef.current) {
        dirtyRef.current = false;
        drewRef.current = true;
        const { fit: f, chroma, sharpen } = paramsRef.current;
        const ck = chroma || {};
        const keyOn = !!ck.enabled;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
        } catch {
          setGlFailed(true); // tainted/undecodable source — fall back below
          return;
        }
        gl.uniform4f(uRect, ...fitRect(vw, vh, canvas.clientWidth, canvas.clientHeight, f));
        gl.uniform3f(uKey, ...hexToRgb01(ck.color));
        gl.uniform1f(uSim, (ck.tolerance ?? 0.4) * 1.5);
        gl.uniform1f(uSoft, (ck.softness ?? 0.08) * 0.5);
        gl.uniform1f(uSpill, ck.spill ?? 0.7);
        gl.uniform1f(uKeyOn, keyOn ? 1 : 0);
        gl.uniform1f(uSharpen, Math.max(0, Math.min(1, sharpen ?? 0)));
        gl.uniform2f(uTexel, 1 / canvas.width, 1 / canvas.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };
    raf = requestAnimationFrame(draw);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      // No loseContext(): the canvas element is discarded with the component,
      // and losing the context would break re-setup if `kind` ever changes.
    };
  }, [kind]);

  const hidden =
    kind === "image" ? (
      <img
        ref={mediaRef}
        src={src}
        alt=""
        crossOrigin="anonymous"
        draggable={false}
        onLoad={() => {
          dirtyRef.current = true;
        }}
        style={{ position: "absolute", left: -10000, top: 0, width: 8, height: 8, opacity: 0, pointerEvents: "none" }}
      />
    ) : (
      <video
        ref={mediaRef}
        src={kind === "video" ? src : undefined}
        crossOrigin="anonymous"
        autoPlay={kind !== "video"}
        playsInline
        muted
        preload="auto"
        draggable={false}
        onLoadedData={() => {
          dirtyRef.current = true;
        }}
        style={{ position: "absolute", left: -10000, top: 0, width: 8, height: 8, opacity: 0, pointerEvents: "none" }}
      />
    );

  // WebGL unavailable or context lost — degrade to the plain media element.
  if (glFailed) {
    if (kind === "image") {
      return <img className={className} src={src} alt="" draggable={false} style={style} />;
    }
    return (
      <video
        ref={mediaRef}
        className={className}
        src={kind === "video" ? src : undefined}
        style={style}
        autoPlay={kind !== "video"}
        playsInline
        muted
        preload="auto"
        draggable={false}
      />
    );
  }

  return (
    <>
      {hidden}
      <canvas ref={canvasRef} className={className} style={{ width: "100%", height: "100%", display: "block", ...style }} />
    </>
  );
}
