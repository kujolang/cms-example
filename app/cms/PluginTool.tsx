import { queues } from "../../lib/plugin-queues";
import { studioDate } from "../../lib/studio-date";
import { useState } from "react";
import {
  preview,
  tools,
  type Inputs,
  type Options,
} from "../../lib/plugin-tools";
import reports from "../../lib/plugin-reports.json";

function exportData(key: string, data: unknown) {
  const file = new Blob([JSON.stringify(data, null, 2) + "\n"], {
    type: "application/json",
  });
  const href = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.download = key + "-draft.json";
  link.href = href;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
function Results({
  values,
}: {
  values: Record<string, string | number | boolean>;
}) {
  return (
    <dl className="tool-results">
      {Object.entries(values).map(([label, value]) => (
        <div key={label}>
          <dt>{label.replaceAll("_", " ")}</dt>
          <dd>{typeof value === "boolean" ? (value ? "Yes" : "No") : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Records({ plugin }: { plugin: string }) {
  const [rows, setRows] = useState<Record<string, string>[]>();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setBusy(true);
    setRows(undefined);
    setError("");
    try {
      const res = await fetch(
        "/api/cms/extensions?view=records&key=" + encodeURIComponent(plugin),
        { cache: "no-store" },
      );
      const body = (await res.json()) as {
        data?: Record<string, string>[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(body.data))
        setError(body.error || "Records unavailable.");
      else setRows(body.data);
    } catch {
      setError("Unable to load records. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const matches = rows?.filter((row) =>
    Object.values(row)
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="tool-metrics">
      <button
        type="button"
        className="button button-secondary"
        disabled={busy}
        onClick={load}
      >
        {busy ? "Loading…" : rows ? "Refresh records" : "Browse live records"}
      </button>
      <p role="status">
        {error ||
          (rows
            ? "Showing " +
              matches?.length +
              " of " +
              rows.length +
              " records from the first page (up to 25)."
            : "")}
      </p>
      {!!rows?.length && (
        <label>
          Filter records
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {matches?.map((row, index) => (
        <Results
          key={index}
          values={Object.fromEntries(
            Object.entries(row).map(([name, value]) => [
              name,
              name.endsWith("_at") ? studioDate(value, true) : value,
            ]),
          )}
        />
      ))}
    </section>
  );
}

function Metrics({ plugin }: { plugin: string }) {
  const [data, setData] = useState<Record<string, number>>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setData(undefined);
    setMessage("");
    try {
      const res = await fetch(
        "/api/cms/extensions?view=metrics&key=" + encodeURIComponent(plugin),
        { cache: "no-store" },
      );
      const body = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: Record<string, number>;
      };
      if (!res.ok || !body.ok) setMessage(body.error || "Report unavailable.");
      else setData(body.data);
    } catch {
      setMessage("Unable to load live data. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="tool-metrics">
      <button
        type="button"
        className="button button-secondary"
        disabled={busy}
        onClick={load}
      >
        {busy
          ? "Reading service…"
          : data
            ? "Refresh live report"
            : "Load live report"}
      </button>
      <div role="status">
        {message}
        {data && <Results values={data} />}
      </div>
    </section>
  );
}

export function PluginTool({
  plugin,
  settings,
}: {
  plugin: string;
  settings: Options;
}) {
  const tool = tools[plugin];
  const [input, update] = useState<Inputs>(() =>
    Object.fromEntries(
      Object.entries(tool.fields).map(([key, f]) => [key, f[1]]),
    ),
  );
  const [message, setMessage] = useState("");
  let output,
    warning = "";
  try {
    output = preview(plugin, settings, input);
  } catch (error) {
    warning = error instanceof Error ? error.message : "Check your inputs.";
  }
  const result = output;
  const data = result?.data ?? result?.rows;
  return (
    <section className="tool-panel" aria-label={tool.title}>
      <p className="eyebrow">Workspace</p>
      <h3>{tool.title}</h3>
      <p>Try your own values. The preview stays in this browser.</p>
      <div className="tool-inputs">
        {Object.entries(tool.fields).map(([key, [label, , type]]) => {
          const change = (value: string) => {
            update({ ...input, [key]: value });
            setMessage("");
          };
          return (
            <label key={key}>
              {label}
              {Array.isArray(type) ? (
                <select
                  value={input[key]}
                  onChange={(e) => change(e.target.value)}
                >
                  {type.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              ) : type === "multiline" ? (
                <textarea
                  rows={4}
                  maxLength={16000}
                  value={input[key]}
                  onChange={(e) => change(e.target.value)}
                />
              ) : (
                <input
                  type={type ?? "text"}
                  min={type === "number" ? 0 : undefined}
                  maxLength={256}
                  value={input[key]}
                  onChange={(e) => change(e.target.value)}
                />
              )}
            </label>
          );
        })}
      </div>
      <div aria-live="polite">
        {warning && <p role="alert">{warning}</p>}
        {result && <Results values={result.rows} />}
      </div>
      {result && (
        <div className="tool-actions">
          {result.href && (
            <a
              href={result.href}
              target="_blank"
              rel="noreferrer"
              className="button button-small"
            >
              {result.action} ↗
            </a>
          )}
          <button
            type="button"
            className="button button-small button-secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  Object.values(result.rows).length === 1
                    ? String(Object.values(result.rows)[0])
                    : JSON.stringify(data, null, 2),
                );
                setMessage("Copied.");
              } catch {
                setMessage("Copy unavailable. Download the draft instead.");
              }
            }}
          >
            Copy result
          </button>
          <button
            type="button"
            className="button button-small button-quiet"
            onClick={() => exportData(plugin, data)}
          >
            Download JSON
          </button>
          <span role="status">{message}</span>
        </div>
      )}
      {Object.hasOwn(queues, plugin) && <Records plugin={plugin} />}
      {Object.hasOwn(reports, plugin) && <Metrics plugin={plugin} />}
    </section>
  );
}
