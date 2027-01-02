/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

export interface ParsedAnnouncementContent {
  headline: string | null
  body: string
}

/**
 * Extracts a standalone leading headline from announcement markdown/text so the
 * dialog can present it as a proper title rather than raw body text.
 * Supports:
 * - Bracketed Chinese titles on the first line: `【线路提速 & 新功能】`
 * - Markdown headings on the first line: `# Title` / `## Title`
 */
export function parseAnnouncementContent(
  rawContent?: string | null
): ParsedAnnouncementContent {
  const normalized = (rawContent ?? '').replaceAll('\r\n', '\n').trim()
  if (!normalized) {
    return { headline: null, body: '' }
  }

  const firstBreak = normalized.indexOf('\n')
  if (firstBreak === -1) {
    return { headline: null, body: normalized }
  }

  const firstLine = normalized.slice(0, firstBreak).trim()
  const rest = normalized.slice(firstBreak + 1).trim()
  if (!rest) {
    return { headline: null, body: normalized }
  }

  const bracketMatch = /^【([^】\n]{1,60})】$/.exec(firstLine)
  if (bracketMatch) {
    return {
      headline: bracketMatch[1].trim(),
      body: rest,
    }
  }

  const headingMatch = /^#{1,3}\s+(.{1,80})$/.exec(firstLine)
  if (headingMatch) {
    return {
      headline: headingMatch[1].trim(),
      body: rest,
    }
  }

  return { headline: null, body: normalized }
}

export const ANNOUNCEMENT_PROSE_CLASS_NAME = [
  'text-[14px] leading-[1.75] text-foreground/90',
  '[&_p]:my-2.5 [&_p]:leading-[1.75]',
  '[&_ol]:my-3 [&_ul]:my-3 [&_ol]:space-y-2.5 [&_ul]:space-y-2 [&_ol]:pl-5 [&_ul]:pl-5',
  '[&_li]:my-0 [&_li]:pl-0.5 [&_li]:leading-[1.7]',
  '[&_li::marker]:font-medium [&_li::marker]:text-muted-foreground',
  '[&_code]:rounded-md [&_code]:border [&_code]:border-border/70 [&_code]:bg-muted/70 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[12.5px] [&_code]:font-medium [&_code]:text-foreground',
  '[&_a]:border-b [&_a]:border-primary/40 [&_a]:font-medium [&_a]:text-primary [&_a]:no-underline hover:[&_a]:border-primary',
  '[&_blockquote]:rounded-r-lg [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:bg-muted/40 [&_blockquote]:py-1.5 [&_blockquote]:pl-3.5 [&_blockquote]:text-muted-foreground',
].join(' ')
