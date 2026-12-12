import { useEffect, useMemo, useState } from "react";
import { useMediaState, mediaApi } from "../../../shared/media";
import MediaStage from "../mediaout/MediaStage";
import LevelMeter from "./LevelMeter";
import MediaToolbar from "./MediaToolbar";
import LayerList from "./LayerList";
import ShotProps from "./ShotProps";
import HotkeyEditor from "./HotkeyEditor";
import { actionForCode, useHotkeys } from "./hotkeys";
import styles from "./MediaLayout.module.css";

function Monitor({ label, onAir, editing, onSelect, children }) {
  return (
    <div
      className={`${styles.monitor} ${editing ? styles.monitorActive : ""}`}
      onClick={onSelect}
      title="Click to edit this composition"
    >
      <div className={styles.monitorLabel}>
        {label}
        {onAir && <span className={styles.onAir}>ON AIR</span>}
      </div>
      <div className={styles.screen}>{children}</div>
    </div>
  );
}

export default function MediaLayout({ embedded = false }) {
  const state = useMediaState();
  const [editing, setEditing] = useState("preview"); // which composition the panels edit
  const [selShot, setSelShot] = useState(null); // { layerId, shotId }
  const api = mediaApi();

  const comp = state?.[editing];
  const layers = useMemo(() => comp?.layers || [], [comp?.layers]);

  const selLayer = layers.find((l) => l.id === selShot?.layerId) || null;
  const selShotObj = selShot
    ? selLayer?.shots?.find((s) => s.id === (selShot.shotId || selLayer.activeShot))
    : null;

  // Bottom "+ Add layer" — new track lands at the bottom of the stack and is
  // numbered by its position from the top, matching the band badges.
  const addLayer = async () => {
    if (!api) return;
    const { layerId } = await api.addEmptyLayer(editing, `Layer ${layers.length + 1}`);
    setSelShot({ layerId, shotId: null });
  };

  const addShot = async (layerId, type) => {
    if (!api) return;
    if (type === "image" || type === "video" || type === "audio") {
      const file = await api.pickFile(type);
      if (!file) return;
      const shotId = await api.addShot(editing, layerId, {
        type,
        media: { path: file.path, name: file.name, kind: file.kind || type },
      });
      setSelShot({ layerId, shotId });
      return;
    }
    const shotId = await api.addShot(editing, layerId, { type });
    setSelShot({ layerId, shotId });
  };

  const take = () => api?.take();
  const [keysOpen, setKeysOpen] = useState(false);
  const hotkeys = useHotkeys();

  // Rebindable hotkeys (see hotkeys.js / HotkeyEditor) + arrow-key nudge.
  // Everything is ignored while typing in fields.
  useEffect(() => {
    const onKey = (e) => {
      if (keysOpen) return; // hotkey editor modal captures its own keys
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      const action = !e.repeat ? actionForCode(hotkeys, e.code) : null;
      if (action) {
        e.preventDefault();
        const layer = layers.find((l) => l.id === selShot?.layerId) || null;
        const shotId = selShot?.shotId || layer?.activeShot || null;
        switch (action) {
          case "take":
            api?.take();
            break;
          case "duplicateShot":
            if (layer && shotId) api?.duplicateShot(editing, layer.id, shotId);
            break;
          case "deleteShot":
            if (layer && shotId) {
              api?.removeShot(editing, layer.id, shotId);
              setSelShot(null);
            }
            break;
          case "duplicateLayer":
            if (layer) api?.duplicateLayer(editing, layer.id);
            break;
          case "prevShot":
          case "nextShot": {
            const shots = layer?.shots || [];
            if (!layer || shots.length === 0) break;
            const cur = shots.findIndex((s) => s.id === shotId);
            const dir = action === "nextShot" ? 1 : -1;
            const i =
              cur < 0
                ? dir === 1
                  ? 0
                  : shots.length - 1
                : (cur + dir + shots.length) % shots.length;
            api?.selectShot(editing, layer.id, shots[i].id);
            setSelShot({ layerId: layer.id, shotId: shots[i].id });
            break;
          }
          default:
            break;
        }
        return;
      }
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || !selShot?.layerId || !api) return;
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) * (e.repeat ? 2 : 1);
      const layer = layers.find((l) => l.id === selShot.layerId);
      if (!layer) return;
      const nx = Math.max(0, Math.min(100 - (layer.w ?? 100), (layer.x ?? 0) + dir[0] * step));
      const ny = Math.max(0, Math.min(100 - (layer.h ?? 100), (layer.y ?? 0) + dir[1] * step));
      // Move the active shot's own box when it has geometry types, so nudging
      // realigns that shot independently of the layer track and sibling shots.
      const shot = layer.shots?.find((s) => s.id === layer.activeShot) || layer.shots?.[0];
      const shotType = shot?.type || layer.type;
      if (shot && ["image", "video", "text", "camera"].includes(shotType)) {
        const g = shot.geom || layer;
        api.updateShot(editing, layer.id, shot.id, {
          geom: {
            x: Math.max(0, Math.min(100 - (g.w ?? 100), (g.x ?? 0) + dir[0] * step)),
            y: Math.max(0, Math.min(100 - (g.h ?? 100), (g.y ?? 0) + dir[1] * step)),
            w: g.w ?? 100,
            h: g.h ?? 100,
          },
        });
      } else {
        api.updateLayer(editing, layer.id, { x: nx, y: ny });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [api, editing, layers, selShot, hotkeys, keysOpen]);

  return (
    <div
      className={styles.layout}
      style={embedded ? { height: "100%", width: "100%", minHeight: 0 } : undefined}
    >
      <MediaToolbar
        state={state}
        editing={editing}
        onEditing={setEditing}
        onTake={take}
        onOpenKeys={() => setKeysOpen(true)}
        hotkeys={hotkeys}
      />
      <HotkeyEditor open={keysOpen} onClose={() => setKeysOpen(false)} />

      <div className={styles.stageRow}>
        <aside className={styles.propsCol}>
          <div className={styles.paneTitle}>Shot properties</div>
          <div className={styles.propsBody}>
            {selShotObj ? (
              <ShotProps
                shot={selShotObj}
                layers={layers}
                layer={selLayer}
                onPatch={(p) => api?.updateShot(editing, selLayer.id, selShotObj.id, p)}
              />
            ) : (
              <div className={styles.empty}>
                {selLayer
                  ? "Pick a shot in the layer deck below"
                  : "Click a shot to activate it and edit its properties"}
              </div>
            )}
          </div>
        </aside>

        <div className={styles.vizStrip}>
          <div className={styles.vizLabel}>PREVIEW</div>
          <LevelMeter scope="preview" />
        </div>

        <Monitor
          label="PREVIEW"
          editing={editing === "preview"}
          onSelect={() => setEditing("preview")}
        >
          <MediaStage
            composition="preview"
            fit="fill"
            editable={editing === "preview"}
            onPatchGeom={(id, geom, shotId) =>
              shotId
                ? api?.updateShot(editing, id, shotId, { geom })
                : api?.updateLayer(editing, id, geom)
            }
            onSelectShot={(layerId, shotId) => {
              api?.selectShot("preview", layerId, shotId);
              setSelShot({ layerId, shotId });
            }}
          />
        </Monitor>
        <Monitor
          label="LIVE"
          onAir={!!state?.programActive}
          editing={editing === "live"}
          onSelect={() => setEditing("live")}
        >
          <MediaStage
            composition="live"
            fit="fill"
            editable={editing === "live"}
            onPatchGeom={(id, geom, shotId) =>
              shotId
                ? api?.updateShot(editing, id, shotId, { geom })
                : api?.updateLayer(editing, id, geom)
            }
            onSelectShot={(layerId, shotId) => {
              api?.selectShot("live", layerId, shotId);
              setSelShot({ layerId, shotId });
            }}
          />
        </Monitor>

        <div className={styles.vizStrip}>
          <div className={styles.vizLabel}>LIVE</div>
          <LevelMeter scope="live" />
        </div>
      </div>

      <LayerList
        layers={layers}
        editing={editing}
        selShot={selShot}
        onSelectShot={(layerId, shotId) => {
          api?.selectShot(editing, layerId, shotId);
          setSelShot({ layerId, shotId });
        }}
        onPatchLayer={(id, p) => api?.updateLayer(editing, id, p)}
        onPatchShot={(layerId, shotId, p) => api?.updateShot(editing, layerId, shotId, p)}
        onAddLayer={addLayer}
        onAddShot={addShot}
        onDuplicateShot={(layerId, shotId) => api?.duplicateShot(editing, layerId, shotId)}
        onRemoveShot={(layerId, shotId) => {
          api?.removeShot(editing, layerId, shotId);
          if (selShot?.layerId === layerId && selShot?.shotId === shotId) setSelShot(null);
        }}
        onMoveShot={(srcLayerId, shotId, dstLayerId, toIndex) => {
          api?.moveShot(editing, srcLayerId, shotId, dstLayerId, toIndex);
          // keep the property panel pointed at the moved shot if it was selected
          setSelShot((s) =>
            s && s.shotId === shotId ? { ...s, layerId: dstLayerId } : s
          );
        }}
        onRemoveLayer={(id) => {
          api?.removeLayer(editing, id);
          if (selShot?.layerId === id) setSelShot(null);
        }}
        onDuplicateLayer={(id) =>
          api?.duplicateLayer(editing, id).then((nid) => nid && setSelShot({ layerId: nid, shotId: null }))
        }
        onMoveLayer={(id, dir) => api?.moveLayer(editing, id, dir)}
      />

    </div>
  );
}
