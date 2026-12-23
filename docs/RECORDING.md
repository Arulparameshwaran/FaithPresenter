# Local recording

FaithPresenter recordings run through an FFmpeg process independent of the
YouTube Live publisher. The recording toolbar supports Audio + Video in MKV or
MP4 (H.264/AAC) and Audio-only in MP3. Video quality presets are 480p, 720p,
and 1080p at 30 fps; the default is Medium (720p). Audio bitrate choices are
128, 192, and 320 kbps.

Display capture reads the selected FaithPresenter physical-display window.
Local Live and Stream Live use their existing independent program renderers;
the Local Live hidden renderer is created only when no Local Live monitor is
open. Program audio is tapped from the selected output's processed audio bus.
Display recordings follow the display's configured program source (including
the Selected output); recording never changes live program state. Recording
may start while the program has no active audio source — silence is fed to
the encoder until program audio appears, at which point the tap connects
automatically.

FFmpeg must be available on `PATH` or through `FFMPEG_PATH`. Intel Quick Sync
is detected from the installed FFmpeg encoders and used when listed; if its
initial startup fails, recording retries with the software H.264 encoder.

Pause and resume suspend and continue the actual FFmpeg process with
`SIGSTOP`/`SIGCONT`. This is supported on Linux and macOS. Windows does not
provide these process signals, so the pause/resume controls are unavailable
there. Stopping closes the FFmpeg input pipes and waits for muxer finalization
before adding the confirmed file to recording history in the application data
folder. The toolbar keeps a REC indicator visible while the session is
recording or paused; its elapsed time and the saved history duration count
active recording time only, excluding pauses.
