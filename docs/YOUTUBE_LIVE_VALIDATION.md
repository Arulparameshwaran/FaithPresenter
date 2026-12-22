# YouTube Live — Phase 1 Validation Checklist

Status: **NOT YET VALIDATED against a real YouTube ingest session.**
Everything below must be executed with a real stream key from
YouTube Studio → Go Live → Stream before Phase 1 can be called complete.

Environment note (2026-12-22): from the development sandbox, TCP/TLS to
`a.rtmps.youtube.com:443` connects but the RTMP handshake never completes
(`IO error: End of file`) — egress appears filtered. Validation must run
on the target network (church LAN / unrestricted connection).

## 0. Pre-flight

- [ ] `ffmpeg` on PATH (`ffmpeg -version` ≥ 6.x, built with `--enable-libx264`, TLS support)
- [ ] Save a real stream key via Settings → Stream → Stream key
- [ ] Confirm only the masked hint (`••••xxxx`) is stored/shown
- [ ] `userData/stream-credentials.json` contains base64 ciphertext only — no plaintext key
- [ ] `userData/stream-settings.json` contains no key material

## 1. Connect — testcard source

- [ ] Start Streaming with source = Test card
- [ ] Status reaches `connecting`, ingest ladder advances
      (`tcp-connected` → `rtmp-handshake` → `connect-ack` → `publish-sent` → `transmitting`)
- [ ] State reaches `live`; uptime/fps/bitrate stats update ~2 Hz
- [ ] **YouTube Studio → Go Live shows "connected" / preview receives the test pattern + tone**
- [ ] Ingest label in UI honestly reads "transmitting — confirm in YouTube Studio"

## 2. Connect — program source

- [ ] Source = Program output; verify the streamed picture matches the
      independent STREAM LIVE program (stream verse slide AND stream lyrics/media
      each tested), while LOCAL LIVE can differ without affecting the stream
- [ ] Stream is letterboxed 16:9, ~30 fps, no obvious frame stalls
- [ ] Local projector output unaffected while streaming
- [ ] Stop → confirm clean shutdown, YouTube shows offline

## 3. Interruption & recovery

- [ ] While live: disable network (or block `a.rtmps.youtube.com`) →
      state leaves `live`, enters `reconnecting` with backoff
- [ ] Re-enable network → stream resumes to `live` without user action
      (within the 3-attempt bound; otherwise lands in `error`)
- [ ] Sustained outage past retry budget → `error` with sanitized message
      (no key/URL in the error text)

## 4. Stop & lifecycle

- [ ] Stop during `live` → confirm dialog → `stopping` → `offline`;
      `pgrep ffmpeg` shows no leftover process
- [ ] Stop during `connecting` → `offline`, no orphan ffmpeg
- [ ] Quit the app mid-stream → ffmpeg terminated, no orphan
- [ ] Start → error → Start again works; second Start while active is rejected

## 5. Credential safety audit

- [ ] During a live run: `cat /proc/$(pgrep ffmpeg)/cmdline` **will** show
      the RTMPS URL including the key — this is the documented residual
      exposure; confirm you accept it or apply mitigations (see AGENTS.md)
- [ ] App logs / console contain no key or full ingest URL
- [ ] `stream:status` payloads contain only `••••last4`
- [ ] A display/slave window calling `stream:start` is denied
- [ ] `git status` shows no credential files; `stream-credentials.json`
      lives only under the OS userData dir

## 6. Performance sanity (i5-6300U / 16 GB)

- [ ] 720p30 software encode keeps `speed ≈ 1.0x`, no growing `drop_frames`
- [ ] Control window stays responsive; local presentation unaffected
- [ ] CPU stays reasonable during program-source capture (~JPEG pump)

## Sign-off

| Item | Result | Date | Notes |
|---|---|---|---|
| Real YouTube ingest (testcard) | ☐ | | |
| Real YouTube ingest (program) | ☐ | | |
| Interruption/recovery | ☐ | | |
| Credential audit | ☐ | | |
