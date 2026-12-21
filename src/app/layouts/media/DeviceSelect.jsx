import { useMediaDevices, deviceLabel } from "./devices";
import styles from "./MediaLayout.module.css";

/**
 * Device <select> + refresh button + lazy permission request.
 * A saved deviceId missing from the enumeration is preserved as a disabled
 * "Disconnected device" option instead of being silently reset.
 *
 * Props:
 *   kind        "audio" | "video"
 *   value       deviceId string | null | "" ("" = system default)
 *   onChange    (deviceId | null | "__none__") => void
 *   allowNone   show a leading "No audio" option that yields "__none__"
 *   noneLabel   label for the allowNone option (default "No audio")
 */
export default function DeviceSelect({ kind, value, onChange, allowNone = false, noneLabel = "No audio" }) {
  const { devices, loading, refresh, requestLabels } = useMediaDevices(kind);
  const labelsBlank = devices.length > 0 && devices.every((d) => !d.label);
  const known = devices.some((d) => d.deviceId === value);
  const missing = !!value && value !== "default" && value !== "__none__" && !known;

  return (
    <div className={styles.devRow}>
      <select
        className={`${styles.devSelect} ${missing ? styles.devSelectWarn : ""}`}
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === "" ? null : v === "__none__" ? "__none__" : v);
        }}
        title={missing ? "The saved device is not connected" : undefined}
      >
        {allowNone && <option value="__none__">{noneLabel}</option>}
        <option value="">Default device</option>
        {missing && (
          <option value={value} disabled>
            ⚠ Disconnected device
          </option>
        )}
        {devices.map((d, i) => (
          <option key={d.deviceId || i} value={d.deviceId}>
            {deviceLabel(d, i, kind)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={styles.iconBtn}
        onClick={refresh}
        disabled={loading}
        title="Refresh device list"
        aria-label="Refresh device list"
      >
        ⟳
      </button>
      {labelsBlank && (
        <button
          type="button"
          className={styles.miniBtn}
          onClick={requestLabels}
          disabled={loading}
          title="Grant camera/mic permission once to show device names"
        >
          {loading ? "…" : "Allow to name devices"}
        </button>
      )}
    </div>
  );
}
