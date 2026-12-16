import { auditDocument } from "../../lib/accessibility-audit.mjs";
import { studioDate } from "../../lib/studio-date";
import { useState } from "react";
import {
  operations,
  controls,
  localInstant,
  publicAuditPath,
} from "../../lib/live-plugins";
import { imported, type Options } from "../../lib/plugin-tools";
import reports from "../../lib/plugin-reports.json";

function exportData(key: string, data: unknown) {
  const file = new Blob([JSON.stringify(data, null, 2) + "\n"], {
    type: "application/json",
  });
  const href = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.download = key + "-results.json";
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

function fieldsLabel(key: string) {
  return key.replaceAll("_", " ").replace(/^./, (s) => s.toUpperCase());
}
function LiveData({
  data,
  content = false,
}: {
  data: unknown;
  content?: boolean;
}) {
  if (Array.isArray(data))
    return data.length ? (
      <>
        {data.map((value, i) => (
          <article className="live-row" key={i}>
            <LiveData data={value} content={content} />
          </article>
        ))}
      </>
    ) : (
      <p>No matching records.</p>
    );
  if (!data || typeof data !== "object")
    return <span>{String(data ?? "—")}</span>;
  const pairs = Object.entries(data);
  const simple = pairs.filter(([, v]) => typeof v !== "object");
  const id = (data as { id?: number }).id;
  return (
    <>
      {content && Number.isSafeInteger(id) && (
        <a className="button button-small" href={"/cms/content/" + id}>
          Edit entry #{id}
        </a>
      )}
      {!!simple.length && (
        <Results
          values={Object.fromEntries(
            simple.map(([k, v]) => [
              fieldsLabel(k),
              k.endsWith("_at") ? studioDate(v, true) : v,
            ]),
          )}
        />
      )}
      {pairs
        .filter(([, v]) => typeof v === "object")
        .map(([k, v]) => (
          <div key={k}>
            <strong>{fieldsLabel(k)}</strong>
            <LiveData data={v} content={content} />
          </div>
        ))}
      {!pairs.length && <p>No displayable fields returned.</p>}
    </>
  );
}

function FieldDesigner() {
  const [rows, set] = useState([
    { label: "", key: "", type: "text", required: false, choices: "" },
  ]);
  return (
    <div className="field-designer">
      <input
        type="hidden"
        name="fields"
        value={JSON.stringify(
          rows.map(({ choices, ...row }) =>
            row.type === "select"
              ? {
                  ...row,
                  options: choices
                    .split("\n")
                    .map((x) => x.trim())
                    .filter(Boolean),
                }
              : row,
          ),
        )}
      />
      {rows.map((row, i) => {
        const update = (values: Partial<typeof row>) =>
          set(rows.map((r, j) => (i === j ? { ...r, ...values } : r)));
        return (
          <fieldset key={i}>
            <legend>Field {i + 1}</legend>
            <label>
              Field label
              <input
                required
                value={row.label}
                onChange={(e) => update({ label: e.target.value })}
              />
            </label>
            <label>
              Field key
              <input
                required
                pattern="[a-z][a-z0-9_]{1,47}"
                value={row.key}
                onChange={(e) => update({ key: e.target.value })}
              />
            </label>
            <label>
              Input type
              <select
                value={row.type}
                onChange={(e) => update({ type: e.target.value })}
              >
                {["text", "email", "textarea", "select", "checkbox"].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </label>
            {row.type === "select" && (
              <label>
                Options, one per line
                <textarea
                  required
                  value={row.choices}
                  onChange={(e) => update({ choices: e.target.value })}
                />
              </label>
            )}
            <label>
              Required
              <input
                type="checkbox"
                checked={row.required}
                onChange={(e) => update({ required: e.target.checked })}
              />
            </label>
            <button
              type="button"
              className="button button-quiet"
              disabled={rows.length === 1}
              onClick={() => set(rows.filter((_, j) => i !== j))}
            >
              Remove field
            </button>
          </fieldset>
        );
      })}
      <button
        type="button"
        className="button button-secondary"
        disabled={rows.length >= 50}
        onClick={() =>
          set([
            ...rows,
            { label: "", key: "", type: "text", required: false, choices: "" },
          ])
        }
      >
        Add field
      </button>
    </div>
  );
}
function LiveAction({
  plugin,
  index,
  settings,
}: {
  plugin: string;
  index: number;
  settings: Options;
}) {
  const op = operations[plugin][index];
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [data, setData] = useState<unknown>(),
    [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  const [uuid, setUuid] = useState(() => crypto.randomUUID());
  const isContent = op.path.startsWith("cms:") && op.path !== "cms:models";
  if (op.path.startsWith("link:"))
    return (
      <a className="button" href={op.path.slice(5)}>
        {op.title} →
      </a>
    );
  async function run(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (
      op.method &&
      !window.confirm(
        op.path === "/v1/work"
          ? "Send all due newsletter messages and confirmation emails for every list?"
          : op.title + "? This sends a live request to the connected service.",
      )
    )
      return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setFailed(false);
    setData(undefined);
    setNotice("Connecting…");
    setFilter("");
    try {
      if (op.path === "audit:accessibility") {
        const path = publicAuditPath(String(form.get("address")));
        const page = await fetch(path, {
          credentials: "omit",
          redirect: "manual",
          cache: "no-store",
        });
        if (!page.ok) throw Error();
        const doc = new DOMParser().parseFromString(
          await page.text(),
          "text/html",
        );
        const report = auditDocument(doc);
        setData({ page: path, findings: report.groups[0].findings });
        setNotice(
          "Page checked for structural accessibility issues. Contrast needs a visual check.",
        );
        return;
      }
      const input: Record<string, string> = {};
      for (const [name, value] of form.entries()) {
        if (typeof value !== "string" && value.size > 64000)
          throw Error("Choose a JSON file under 64 KB.");
        if (
          typeof value !== "string" &&
          name === "batch" &&
          value.name.toLowerCase().endsWith(".csv")
        ) {
          const batches = imported(
            await value.text(),
            String(settings.separator),
            Number(settings.batch_size),
          ).data;
          if (batches.length !== 1)
            throw Error(
              "Choose a single CSV batch within the configured limit.",
            );
          input[name] = JSON.stringify(batches[0]);
        } else
          input[name] = typeof value === "string" ? value : await value.text();
      }
      for (const { key, type } of controls(op))
        if (type === "datetime") input[key] = localInstant(input[key]);
      const res = await fetch("/api/cms/plugin-operations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Operation": "1",
        },
        body: JSON.stringify({
          plugin,
          operation: index,
          input,
          confirm: !!op.method,
        }),
      });
      const reply = (await res.json()) as { message: string; result?: unknown };
      setNotice(reply.message);
      setFailed(!res.ok);
      if (res.ok) {
        setData(reply.result);
        setUuid(crypto.randomUUID());
      }
    } catch (error) {
      setFailed(true);
      setNotice(
        error instanceof Error &&
          (error.message.startsWith("Choose a") ||
            plugin === "content_importer")
          ? error.message
          : "Connection interrupted. Check the service before trying again.",
      );
    } finally {
      setBusy(false);
    }
  }
  const defaults: Record<string, string> = {
    request_id: controls(op).some((f) => f.type === "uuid") ? uuid : "",
    revision: "0",
    expected_version: "0",
    expected_revision: "0",
    segment: "all",
    basis_points: String(Number(settings.rate_percent || 15) * 100),
    mode: String(settings.task || "summary"),
    medium: String(settings.medium || "email"),
    source: String(settings.source_name || ""),
    minimum: String(settings.min_total || 0),
  };
  const filtered =
    data && typeof data === "object" && filter
      ? Object.fromEntries(
          Object.entries(data).map(([k, v]) => [
            k,
            Array.isArray(v)
              ? v.filter((item) =>
                  JSON.stringify(item)
                    .toLowerCase()
                    .includes(filter.toLowerCase()),
                )
              : v,
          ]),
        )
      : data;
  return (
    <>
      <form onSubmit={run} className="live-form">
        <fieldset disabled={busy}>
          {op.path === "audit:accessibility" && (
            <label>
              Public page path
              <input required name="address" defaultValue="/" />
            </label>
          )}
          {controls(op).map(({ key, type }) =>
            type === "controls" ? (
              <FieldDesigner key={key} />
            ) : type === "uuid" ? (
              <input type="hidden" name={key} value={uuid} key={key} />
            ) : (
              <label key={key}>
                {key === "record" ? "Record ID" : fieldsLabel(key)}
                {type === "datetime" && " (your local time)"}
                {type === "optional" ? " (optional)" : ""}
                {type.includes(",") ? (
                  <select name={key} defaultValue={defaults[key]}>
                    {type.split(",").map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                ) : type === "textarea" ? (
                  <textarea required name={key} rows={4} maxLength={32000} />
                ) : type === "file" ? (
                  <input
                    type="file"
                    accept={key === "batch" ? ".csv,.json" : ".json"}
                    required
                    name={key}
                  />
                ) : (
                  <input
                    name={key}
                    type={
                      type === "datetime"
                        ? "datetime-local"
                        : type === "optional"
                          ? "text"
                          : type
                    }
                    min={type === "number" ? 0 : undefined}
                    maxLength={256}
                    defaultValue={defaults[key]}
                    required={type !== "optional"}
                  />
                )}
                {key === "expected_version" || key === "revision" ? (
                  <small>
                    Use zero for new records, or the current version to edit.
                  </small>
                ) : null}
              </label>
            ),
          )}
          <button className="button" type="submit">
            {busy
              ? "Working…"
              : op.method
                ? op.title
                : data
                  ? "Refresh results"
                  : "Load " + op.title.toLowerCase()}
          </button>
        </fieldset>
      </form>
      <p role={failed ? "alert" : "status"}>{notice}</p>
      {data != null && (
        <div className="live-output">
          <div className="tool-actions">
            <label>
              Filter loaded rows
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => exportData(plugin, data)}
            >
              Export results
            </button>
          </div>
          <LiveData data={filtered} content={isContent} />
        </div>
      )}
    </>
  );
}
export function PluginTool({
  plugin,
  settings,
}: {
  plugin: string;
  settings: Options;
}) {
  const [index, set] = useState(0);
  const list = operations[plugin];
  return (
    <section className="tool-panel">
      <p className="eyebrow">Live management</p>
      <h3>{list[index].title}</h3>
      <div className="live-tabs">
        {list.map((op, i) => (
          <button
            type="button"
            aria-pressed={index === i}
            key={op.title}
            onClick={() => set(i)}
          >
            {op.title}
          </button>
        ))}
      </div>
      {list[index].path.startsWith("cms:") &&
        !["cms:models", "cms:*", "cms:new"].includes(list[index].path) && (
          <a
            className="button button-secondary"
            href={
              "/cms/content/new?model=" +
              encodeURIComponent(list[index].path.slice(4))
            }
          >
            Create entry
          </a>
        )}
      <LiveAction
        key={index}
        plugin={plugin}
        index={index}
        settings={settings}
      />
      {Object.hasOwn(reports, plugin) && <Metrics plugin={plugin} />}
    </section>
  );
}
