import { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import { api } from '../api/client';
import useApi from '../hooks/useApi';
import { ErrorBanner, Notice, Spinner } from './ui';
import NoAnalysis from './NoAnalysis';
import { STATUS_META } from '../utils/format';

const PATCHABLE = ['at-risk', 'oversized', 'unset', 'right-sized'];
const CONTEXT = 3;

/** Turn a line diff into rows, collapsing long unchanged stretches to a few lines of context. */
function buildRows(original, patched) {
  const rows = [];
  let oldNo = 1;
  let newNo = 1;
  for (const part of diffLines(original, patched)) {
    const lines = part.value.replace(/\n$/, '').split('\n');
    if (part.added || part.removed) {
      for (const text of lines) {
        rows.push({
          type: part.added ? 'add' : 'del',
          text,
          old: part.removed ? oldNo++ : '',
          new: part.added ? newNo++ : '',
        });
      }
      continue;
    }
    const keep = (text, i) => rows.push({ type: 'ctx', text, old: oldNo + i, new: newNo + i });
    if (lines.length > CONTEXT * 2 + 1) {
      lines.slice(0, CONTEXT).forEach(keep);
      rows.push({ type: 'gap', text: `… ${lines.length - CONTEXT * 2} unchanged lines …` });
      lines.slice(-CONTEXT).forEach((t, i) => keep(t, lines.length - CONTEXT + i));
    } else {
      lines.forEach(keep);
    }
    oldNo += lines.length;
    newNo += lines.length;
  }
  // Drop leading/trailing context-only gaps when the file starts/ends unchanged.
  return rows;
}

function DiffView({ file }) {
  const rows = useMemo(() => buildRows(file.original, file.patched), [file]);
  if (!file.changes.length) return <p className="muted small">No changes in this file.</p>;
  return (
    <div className="diff" role="table">
      {rows.map((r, i) =>
        r.type === 'gap' ? (
          <div key={i} className="diff__gap">
            {r.text}
          </div>
        ) : (
          <div key={i} className={`diff__row diff__row--${r.type}`}>
            <span className="diff__no">{r.old}</span>
            <span className="diff__no">{r.new}</span>
            <span className="diff__sign">{r.type === 'add' ? '+' : r.type === 'del' ? '−' : ' '}</span>
            <code>{r.text || ' '}</code>
          </div>
        ),
      )}
    </div>
  );
}

export default function ExportPanel({ clusterId, analysis, goTo }) {
  const [statuses, setStatuses] = useState(PATCHABLE);
  const [active, setActive] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(null);

  const preview = useApi(
    () => api.exportPreview(clusterId, statuses),
    analysis && statuses.length ? `${clusterId}:${analysis._id}:${[...statuses].sort().join(',')}` : null,
  );
  const { data } = preview;
  const error = preview.error || downloadError;

  if (!analysis) return <NoAnalysis goTo={goTo} />;

  const toggle = (s) => setStatuses((list) => (list.includes(s) ? list.filter((x) => x !== s) : [...list, s]));

  async function download() {
    setDownloading(true);
    try {
      const { blob, filename } = await api.exportDownload(clusterId, statuses);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloading(false);
    }
  }

  const file = data?.files[Math.min(active, data.files.length - 1)];

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="checks">
          <span className="muted small">Patch workloads that are:</span>
          {PATCHABLE.map((s) => (
            <label key={s} className="check">
              <input type="checkbox" checked={statuses.includes(s)} onChange={() => toggle(s)} />
              {STATUS_META[s].label}
            </label>
          ))}
        </div>
        <button
          type="button"
          className="btn btn--primary"
          onClick={download}
          disabled={!data || !data.totalChanges || downloading}
        >
          {downloading ? 'Preparing…' : 'Download rightsized YAML'}
        </button>
      </div>

      {!statuses.length && <Notice>Select at least one status to patch.</Notice>}
      <ErrorBanner error={error} onDismiss={downloadError ? () => setDownloadError(null) : undefined} />
      {statuses.length > 0 && !data && !error && <Spinner label="Building patches" />}

      {data && (
        <>
          <Notice tone="info">
            <b>{data.totalChanges}</b> values changed across {data.files.filter((f) => f.changes.length).length}{' '}
            file(s). Only <span className="mono">resources</span> fields are touched; comments and every other line are
            kept as-is. Review the diff, then <span className="mono">kubectl apply -f</span> or commit it to your GitOps
            repo.
          </Notice>
          <div className="filetabs">
            {data.files.map((f, i) => (
              <button
                key={f.filename}
                type="button"
                className={i === active ? 'is-active' : ''}
                onClick={() => setActive(i)}
              >
                <span className="mono">{f.filename}</span>
                <span className="segmented__count">{f.changes.length}</span>
              </button>
            ))}
          </div>
          {file && (
            <section className="card card--flush">
              <DiffView file={file} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
