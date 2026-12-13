/**
 * Plain-text transcript of a conversation for an outside summarizer: reasoning dropped, credentials masked.
 * @module dsh-compaction-outsource/transcript
 */

const TOOL_BLOCK_CHARS = 1500
// Each rule is [pattern, replacement]. A replacement keeps any leading context (a variable name, a URL's user)
// so the summary still says *what* was there, only not the value.
// Name-based rule: the name must END with the keyword (so `OPENAI_API_KEY=` and `DB_PASSWORD=` match, while
// `max_tokens: 128000` does not) and is not glued to a letter or digit before it (`\b` alone missed `_KEY`).
const SECRET_NAME = String.raw`[A-Za-z0-9_.-]*?(?:api[-_ ]?key|access[-_]?key|private[-_]?key|client[-_]?secret|secret|token|passw(?:or)?d|pwd|credentials?)`
const SECRET_PATTERNS = [
  // Private key blocks (PEM / OpenSSH); a block cut off by the tool-output limit is masked to the end.
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '[redacted private key]'],
  // Password inside a URL: scheme://user:PASSWORD@host
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s/@]+@/gi, '$1[redacted]@'],
  // Well-known token shapes.
  [/\bsk-[A-Za-z0-9_-]{16,}/g, '[redacted]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[redacted]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '[redacted]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[redacted]'],
  [/\bAIza[0-9A-Za-z_-]{35}/g, '[redacted]'],
  [/\bhf_[A-Za-z0-9]{30,}/g, '[redacted]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, '[redacted]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[redacted]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi, '$1[redacted]'],
  // NAME=value, NAME: value, "name": "value" where NAME ends with a secret-like word.
  [new RegExp(String.raw`(^|[^A-Za-z0-9])(${SECRET_NAME})(["']?\s*[:=]\s*["']?)[^\s"',;]{8,}`, 'gim'), '$1$2$3[redacted]'],
]


/** Strip anything that looks like a credential before the transcript leaves the machine. */
export function redact(text) {
  return SECRET_PATTERNS.reduce((out, [re, replacement]) => out.replace(re, replacement), text)
}

function blockText(block) {
  if (typeof block === 'string') return block
  if (block === null || typeof block !== 'object') return ''
  if (block.type === 'text') return block.text ?? ''
  if (/think|reason/i.test(block.type ?? '')) return ''
  if (/image/i.test(block.type ?? '')) return '[image]'
  const raw = JSON.stringify(block)
  return `[${block.type ?? 'block'}] ${raw.length > TOOL_BLOCK_CHARS ? `${raw.slice(0, TOOL_BLOCK_CHARS)}…` : raw}`
}

/** Plain-text transcript of the messages to condense (reasoning dropped, credentials masked). */
export function messagesToText(messages) {
  const parts = []
  for (const message of messages) {
    const content = Array.isArray(message.content) ? message.content : [message.content]
    const text = content.map(blockText).filter((t) => t.length > 0).join('\n')
    if (text.length > 0) parts.push(`### ${message.role}\n${text}`)
  }
  return redact(parts.join('\n\n'))
}


/** Text of one message (blocks joined, reasoning dropped). */
export function messageText(message) {
  const content = Array.isArray(message.content) ? message.content : [message.content]
  return content.map(blockText).filter((t) => t.length > 0).join('\n')
}

/**
 * Split the engine's request into its own summarization directive (the final user message, which carries the
 * required `## ` section layout) and the conversation before it. The outside AI is given the engine's own
 * directive, so its checkpoint has exactly the structure a locally written one would have.
 * @param messages - the compaction request messages.
 * @returns `{ directive, conversation }`; `directive` is '' when the last message has no section layout.
 */
export function splitDirective(messages) {
  const last = messages[messages.length - 1]
  const text = last && last.role === 'user' ? messageText(last) : ''
  return /^## .+$/m.test(text)
    ? { directive: text, conversation: messages.slice(0, -1) }
    : { directive: '', conversation: messages }
}

/** The `## ` section titles, in order, that the directive requires. */
export function requiredHeadings(directive) {
  return [...directive.matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1])
}

/**
 * Make an outside AI's answer look like a locally written checkpoint: drop a chatty preface before the first
 * required heading and unwrap a code fence around the whole answer.
 */
export function normalizeCheckpoint(text, headings) {
  let out = text.trim().replace(/^```[a-z]*\n([\s\S]*?)\n```$/i, '$1').trim()
  if (headings.length > 0) {
    const at = out.indexOf(`## ${headings[0]}`)
    if (at > 0) out = out.slice(at)
  }
  return out
}

/**
 * Check that a checkpoint is usable in place of a locally written one.
 * @param text - the normalized checkpoint.
 * @param headings - required section titles in order (empty = only the size checks apply).
 * @param sourceChars - size of the conversation it condenses.
 * @returns `{ ok, problems }`.
 */
export function validateCheckpoint(text, headings, sourceChars) {
  const problems = []
  let from = 0
  for (const heading of headings) {
    const at = text.indexOf(`## ${heading}`, from)
    if (at < 0) problems.push(`missing or out-of-order section "${heading}"`)
    else from = at + heading.length
  }
  // A refusal that still happens to carry the section titles is rejected too (content filters of the outside AI).
  if (/(I can(?:no|')t (?:help|assist|comply)|I'm sorry, but|I am unable to)|無法協助|不能協助|抱歉.{0,10}無法/i.test(text.slice(0, 400))) {
    problems.push('looks like a refusal')
  }
  if (text.length < 200) problems.push('too short to be a checkpoint')
  if (sourceChars > 0 && text.length >= sourceChars) problems.push('not shorter than the conversation')
  return { ok: problems.length === 0, problems }
}
