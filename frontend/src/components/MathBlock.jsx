// src/components/MathBlock.jsx
import React, { useEffect, useRef } from 'react';
import katex from 'katex';

/**
 * 渲染单个 LaTeX 片段
 * @param {string}  tex        LaTeX 源码（不含 \[...\] 外壳）
 * @param {boolean} display    true = 块级，false = 行内
 */
export function MathSpan({ tex, display = false }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!ref.current) return;
    try {
      katex.render(tex.trim(), ref.current, {
        displayMode:       display,
        throwOnError:      false,
        strict:            false,
        trust:             false,
        // 允许化学命令
        macros: {
          '\\xrightarrow': '\\xrightarrow',
        },
      });
    } catch (e) {
      // KaTeX 失败时回退到原始文本
      ref.current.textContent = tex;
    }
  }, [tex, display]);

  return (
    <span
      ref={ref}
      className={display
        ? 'block my-4 overflow-x-auto text-center'
        : 'inline'}
    />
  );
}

/**
 * 将含 \[...\] / \(...\) 的文本拆分为
 * 文本段 + 数学段 的数组，供 MarkdownBlock 使用
 *
 * 返回：[{ type: 'text'|'block'|'inline', content: string }, ...]
 */
export function splitMath(text) {
  const segments = [];
  // 先处理块级 \[...\]，再处理行内 \(...\)
  const blockRe  = /\\\[([\s\S]*?)\\\]/g;
  const inlineRe = /\\\(([\s\S]*?)\\\)/g;

  // 合并两种模式，按位置排序
  const tokens = [];
  let m;
  while ((m = blockRe.exec(text))  !== null)
    tokens.push({ start: m.index, end: m.index + m[0].length, type: 'block',  content: m[1] });
  while ((m = inlineRe.exec(text)) !== null)
    tokens.push({ start: m.index, end: m.index + m[0].length, type: 'inline', content: m[1] });
  tokens.sort((a, b) => a.start - b.start);

  let cursor = 0;
  for (const tok of tokens) {
    if (tok.start > cursor)
      segments.push({ type: 'text', content: text.slice(cursor, tok.start) });
    segments.push({ type: tok.type, content: tok.content });
    cursor = tok.end;
  }
  if (cursor < text.length)
    segments.push({ type: 'text', content: text.slice(cursor) });

  return segments.length ? segments : [{ type: 'text', content: text }];
}