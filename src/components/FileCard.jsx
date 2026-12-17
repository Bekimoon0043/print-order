import React from 'react';
import { formatBytes, isAutoCadFile } from '../../shared/files.js';
import { formatMoney } from '../../shared/pricing.js';

export default function FileCard({ file, index, pricing, onChange, onRemove }) {
  const paper = pricing.papers.find((item) => item.id === file.paperId) || pricing.papers[0];
  const groups = [...new Set(pricing.papers.map((item) => item.group.en))];
  const isCad = isAutoCadFile(file.name);

  function selectPaper(paperId) {
    const nextPaper = pricing.papers.find((item) => item.id === paperId);
    const colorMode = nextPaper[file.colorMode] != null
      ? file.colorMode
      : nextPaper.bw != null ? 'bw' : 'color';
    const availableExtras = pricing.extras
      .filter((extra) => extra.prices[nextPaper.size] != null)
      .map((extra) => extra.id);
    onChange(file.id, {
      paperId,
      colorMode,
      duplex: nextPaper.duplex ? file.duplex : false,
      extras: file.extras.filter((id) => availableExtras.includes(id)),
    });
  }

  function toggleExtra(extraId) {
    const extra = pricing.extras.find((item) => item.id === extraId);
    let extras = file.extras.filter((id) => id !== extraId);
    if (!file.extras.includes(extraId)) {
      if (extra.group) {
        const groupIds = pricing.extras.filter((item) => item.group === extra.group).map((item) => item.id);
        extras = extras.filter((id) => !groupIds.includes(id));
      }
      extras.push(extraId);
    }
    onChange(file.id, { extras });
  }

  return (
    <article className="file-card">
      <div className="file-card-header">
        <div className={`file-type-icon ${file.type === 'application/pdf' ? 'pdf' : isCad ? 'cad' : ''}`}>
          {file.type === 'application/pdf' ? 'PDF' : isCad ? 'CAD' : 'IMG'}
        </div>
        <div className="file-title">
          <h3 title={file.name}>{file.name}</h3>
          <p>{formatBytes(file.size)} <span>·</span> {file.pages} {isCad ? (file.pages === 1 ? 'sheet' : 'sheets') : (file.pages === 1 ? 'page' : 'pages')}</p>
        </div>
        <span className="file-number">{String(index + 1).padStart(2, '0')}</span>
        <button className="icon-button" type="button" onClick={() => onRemove(file.id)} aria-label={`Remove ${file.name}`}>×</button>
      </div>

      <div className={`file-options ${isCad ? 'has-cad-pages' : ''}`}>
        <label className="field full-field">
          <span>Paper & size</span>
          <select value={file.paperId} onChange={(event) => selectPaper(event.target.value)}>
            {groups.map((group) => (
              <optgroup label={group} key={group}>
                {pricing.papers.filter((item) => item.group.en === group).map((item) => (
                  <option value={item.id} key={item.id}>{item.label.en}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <div className="field">
          <span>Printing</span>
          <div className="segmented-control">
            <button type="button" className={file.colorMode === 'bw' ? 'selected' : ''} disabled={paper.bw == null} onClick={() => onChange(file.id, { colorMode: 'bw' })}>
              {paper.bwLabel?.en || 'Black & white'}
            </button>
            <button type="button" className={file.colorMode === 'color' ? 'selected' : ''} disabled={paper.color == null} onClick={() => onChange(file.id, { colorMode: 'color' })}>
              Color
            </button>
          </div>
        </div>

        <label className="field copies-field">
          <span>Copies</span>
          <input type="number" min="1" max="500" value={file.copies} onChange={(event) => onChange(file.id, { copies: Math.max(1, Math.min(500, Math.floor(Number(event.target.value) || 1))) })} />
        </label>

        {isCad && (
          <label className="field cad-pages-field">
            <span>Sheets</span>
            <input type="number" min="1" max="2000" value={file.pages} onChange={(event) => onChange(file.id, { pages: Math.max(1, Math.min(2000, Math.floor(Number(event.target.value) || 1))) })} />
          </label>
        )}

        <div className="compact-options full-field">
          {paper.duplex && (
            <label className="check-option">
              <input type="checkbox" checked={file.duplex} onChange={(event) => onChange(file.id, { duplex: event.target.checked })} />
              <span><strong>Double-sided</strong><small>Save {pricing.duplexDiscountPercent}% on printing</small></span>
            </label>
          )}
          <div className="page-count-note">{isCad ? 'Confirm the number of layouts or sheets to print · ' : ''}Unit price: {formatMoney(paper[file.colorMode], pricing.currency)} / {isCad ? 'sheet' : 'page'}</div>
        </div>

        {pricing.extras.some((extra) => extra.prices[paper.size] != null) && (
          <fieldset className="finishing-options full-field">
            <legend>Finishing</legend>
            <div>
              {pricing.extras.filter((extra) => extra.prices[paper.size] != null).map((extra) => (
                <label className={`finish-chip ${file.extras.includes(extra.id) ? 'selected' : ''}`} key={extra.id}>
                  <input type="checkbox" checked={file.extras.includes(extra.id)} onChange={() => toggleExtra(extra.id)} />
                  <span>{extra.label.en}</span>
                  <small>+{formatMoney(extra.prices[paper.size], pricing.currency)} / {extra.per === 'copy' ? 'copy' : 'sheet'}</small>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </article>
  );
}
