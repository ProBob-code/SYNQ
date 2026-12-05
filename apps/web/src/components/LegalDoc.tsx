// The Terms of use, Privacy policy and Safety measures, shown in the app from
// the same Markdown files HR and legal edit (docs/legal/*.md), so there is one
// text only. A small renderer for the Markdown those files use: headings,
// paragraphs, lists, tables, **bold**, *italic*, `code` and links. It builds
// React elements (no raw HTML), and only links inside SYNQ or to https:// work.
import type { ReactNode } from "react";
import terms from "../../../../docs/legal/terms-of-use.md?raw";
import privacy from "../../../../docs/legal/privacy-policy.md?raw";
import safety from "../../../../docs/legal/safety-measures.md?raw";

export const LEGAL_DOCS = {
  privacy: { title: "Privacy policy", path: "#/privacy", text: privacy },
  terms: { title: "Terms of use", path: "#/terms", text: terms },
  safety: { title: "Safety measures", path: "#/safety", text: safety },
} as const;
export type LegalDocId = keyof typeof LEGAL_DOCS;

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[(.+?)\]\((.+?)\)/g;
  let last = 0, m: RegExpExecArray | null, i = key * 1000;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<b key={i++}>{inline(m[1], i)}</b>);
    else if (m[2] !== undefined) out.push(<i key={i++}>{inline(m[2], i)}</i>);
    else if (m[3] !== undefined) out.push(<code key={i++} className="mono">{m[3]}</code>);
    else {
      const href = m[5].startsWith("#/") || m[5].startsWith("https://") ? m[5] : undefined;
      out.push(href ? <a key={i++} href={href} rel="noreferrer">{inline(m[4], i)}</a> : <span key={i++}>{inline(m[4], i)}</span>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block = { t: "h"; level: number; text: string } | { t: "p"; text: string } | { t: "ul" | "ol"; items: string[] } | { t: "table"; rows: string[][] };

function parse(md: string): Block[] {
  const blocks: Block[] = [];
  const lines = md.replace(/\r/g, "").split("\n");
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line.trim()) continue;
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { blocks.push({ t: "h", level: h[1].length, text: h[2] }); continue; }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      for (; n < lines.length && lines[n].startsWith("|"); n++) {
        const cells = lines[n].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
      }
      n--;
      blocks.push({ t: "table", rows });
      continue;
    }
    const li = /^(\s*)(-|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      const kind = li[2] === "-" ? "ul" : "ol";
      const items: string[] = [];
      for (; n < lines.length; n++) {
        const m = /^(\s*)(-|\d+\.)\s+(.*)$/.exec(lines[n]);
        if (m && (m[2] === "-") === (kind === "ul")) items.push(m[3]);
        else if (lines[n].startsWith("  ") && lines[n].trim() && items.length) items[items.length - 1] += " " + lines[n].trim();
        else break;
      }
      n--;
      blocks.push({ t: kind, items });
      continue;
    }
    let text = line;
    while (n + 1 < lines.length && lines[n + 1].trim() && !/^(#|\||\s*-\s|\s*\d+\.\s)/.test(lines[n + 1])) text += " " + lines[++n].trim();
    blocks.push({ t: "p", text });
  }
  return blocks;
}

export function LegalDoc({ id }: { id: LegalDocId }) {
  const blocks = parse(LEGAL_DOCS[id].text);
  return (
    <article className="col gap-8 legal">
      {blocks.map((b, i) => {
        if (b.t === "h") return b.level === 1 ? <h1 key={i} style={{ fontSize: 22 }}>{inline(b.text, i)}</h1> : b.level === 2 ? <h2 key={i} style={{ fontSize: 18, marginTop: 12 }}>{inline(b.text, i)}</h2> : <h3 key={i} style={{ fontSize: 15, marginTop: 6 }}>{inline(b.text, i)}</h3>;
        if (b.t === "p") return <p key={i} className="small" style={{ margin: 0, lineHeight: 1.55 }}>{inline(b.text, i)}</p>;
        if (b.t !== "table") {
          const items = b.items.map((x, j) => <li key={j} style={{ marginBottom: 4 }}>{inline(x, i * 100 + j)}</li>);
          const style = { margin: 0, paddingLeft: 22, lineHeight: 1.55 };
          return b.t === "ol" ? <ol key={i} className="small" style={style}>{items}</ol> : <ul key={i} className="small" style={style}>{items}</ul>;
        }
        const [head, ...rows] = b.rows;
        return (
          <div key={i} className="table-wrap">
            <table className="t small">
              <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, j)}</th>)}</tr></thead>
              <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} style={{ whiteSpace: "normal" }}>{inline(c, j)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </article>
  );
}

/** Links to the three documents (sign-in page, phone, registration). */
export function LegalLinks({ className = "tiny" }: { className?: string }) {
  return (
    <span className={className}>
      <a href="#/privacy">Privacy policy</a> · <a href="#/terms">Terms of use</a> · <a href="#/safety">Safety measures</a>
    </span>
  );
}
