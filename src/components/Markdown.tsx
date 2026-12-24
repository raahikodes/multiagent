"use client";

import { useMemo, useState } from "react";
import { Ms } from "./ProviderLogo";
import { bridge, hasBridge } from "@/lib/bridge";

function inline(text: string, keyPrefix = "i"): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))|(https?:\/\/[^\s<)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = regex.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("[")) {
      const mm = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (mm) {
        nodes.push(
          <a
            key={key}
            href={mm[2]}
            onClick={(e) => {
              e.preventDefault();
              if (hasBridge() && /^https?:/.test(mm[2])) bridge().shell.openExternal(mm[2]);
            }}
          >
            {mm[1]}
          </a>,
        );
      }
    } else if (token.startsWith("http")) {
      nodes.push(
        <a
          key={key}
          href={token}
          onClick={(e) => {
            e.preventDefault();
            if (hasBridge()) bridge().shell.openExternal(token);
          }}
        >
          {token}
        </a>,
      );
    }
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-card">
      <div className="code-card-head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-light-on-surface-variant hover:text-light-on-surface"
          title="Copy code"
          onClick={async () => {
            if (hasBridge()) await bridge().clipboard.write(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
        >
          <Ms name={copied ? "check" : "content_copy"} className="text-[13px]" />
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function Markdown({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const parts: { type: "text" | "code"; content: string; lang?: string }[] = [];
    const fence = /```([\w+-]*)\n?([\s\S]*?)```/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = fence.exec(content))) {
      if (m.index > last) parts.push({ type: "text", content: content.slice(last, m.index) });
      parts.push({ type: "code", lang: m[1] || "", content: m[2].replace(/\n$/, "") });
      last = m.index + m[0].length;
    }
    if (last < content.length) parts.push({ type: "text", content: content.slice(last) });
    return parts;
  }, [content]);

  return (
    <div className="relay-markdown">
      {blocks.map((b, bi) => {
        if (b.type === "code") return <CodeBlock key={bi} lang={b.lang || ""} code={b.content} />;
        const lines = b.content.split("\n");
        const out: React.ReactNode[] = [];
        let list: { ordered: boolean; items: string[] } | null = null;
        let table: string[][] | null = null;
        let para: string[] = [];

        const flushPara = () => {
          if (!para.length) return;
          out.push(<p key={`p-${bi}-${out.length}`}>{inline(para.join(" "), `p${bi}`)}</p>);
          para = [];
        };
        const flushList = () => {
          if (!list) return;
          const items = list.items.map((it, i) => <li key={i}>{inline(it, `l${bi}-${out.length}-${i}`)}</li>);
          out.push(list.ordered ? <ol key={`l-${bi}-${out.length}`}>{items}</ol> : <ul key={`l-${bi}-${out.length}`}>{items}</ul>);
          list = null;
        };
        const flushTable = () => {
          if (!table) return;
          const rows = table.filter((r) => !r.every((c) => /^:?-+:?$/.test(c.trim())));
          if (rows.length) {
            out.push(
              <table key={`t-${bi}-${out.length}`}>
                <thead>
                  <tr>{rows[0].map((c, i) => <th key={i}>{inline(c.trim(), `th${bi}-${i}`)}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.slice(1).map((r, i) => (
                    <tr key={i}>{r.map((c, j) => <td key={j}>{inline(c.trim(), `td${bi}-${i}-${j}`)}</td>)}</tr>
                  ))}
                </tbody>
              </table>,
            );
          }
          table = null;
        };

        for (const rawLine of lines) {
          const line = rawLine.replace(/\s+$/, "");
          if (/^\|.*\|$/.test(line.trim())) {
            flushPara();
            flushList();
            table = table ?? [];
            table.push(line.trim().slice(1, -1).split("|"));
            continue;
          }
          flushTable();
          if (!line.trim()) {
            flushPara();
            flushList();
            continue;
          }
          const heading = line.match(/^(#{1,4})\s+(.*)$/);
          if (heading) {
            flushPara();
            flushList();
            const level = heading[1].length;
            const Tag = (`h${level}` as unknown) as "h1";
            out.push(<Tag key={`h-${bi}-${out.length}`}>{inline(heading[2], `h${bi}`)}</Tag>);
            continue;
          }
          if (/^(---|\*\*\*|___)\s*$/.test(line.trim())) {
            flushPara();
            flushList();
            out.push(<hr key={`hr-${bi}-${out.length}`} />);
            continue;
          }
          if (/^>\s?/.test(line.trim())) {
            flushPara();
            flushList();
            out.push(<blockquote key={`q-${bi}-${out.length}`}>{inline(line.trim().replace(/^>\s?/, ""), `q${bi}`)}</blockquote>);
            continue;
          }
          const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
          const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
          if (bullet || ordered) {
            flushPara();
            const isOrdered = Boolean(ordered);
            if (!list || list.ordered !== isOrdered) {
              flushList();
              list = { ordered: isOrdered, items: [] };
            }
            list.items.push((bullet ? bullet[1] : ordered![1]) as string);
            continue;
          }
          if (list) {
            if (/^\s{2,}/.test(line) && list.items.length) {
              list.items[list.items.length - 1] += " " + line.trim();
              continue;
            }
            flushList();
          }
          para.push(line.trim());
        }
        flushPara();
        flushList();
        flushTable();
        return out;
      })}
    </div>
  );
}
