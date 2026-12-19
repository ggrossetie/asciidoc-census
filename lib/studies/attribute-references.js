// Measures what would change if an attribute reference were a node of the inline grammar (resolved once the
// structure is known) instead of being replaced by the inline preprocessor before parsing (SDR-5).
// In that "static" model, the value of an attribute can't contribute to the syntax around the reference.
//
// The study mirrors Asciidoctor (lib/asciidoctor/substitutors.rb and rx.rb): the attributes substitution runs
// after quotes and before replacements, macros and post_replacements. A value is therefore never searched for
// formatting marks, but it's searched for macros, URLs, replacements and character references.

// same as Asciidoctor's AttributeReferenceRx, without {set:...} and {counter:...} (SDR-11, asciidoc-lang#74)
const AttributeReferenceRx = /(\\)?\{(\w[\w-]*)\}/g
const AttributeEntryRx = /^:(!?\w[^:]*?!?):(?:[ \t]+(.*))?$/
// Asciidoctor's AttributeEntryPassMacroRx
const AttributeEntryPassMacroRx = /^pass:([a-z]+(?:,[a-z-]+)*)?\[(.*)\]$/
const DirectiveRx = /^\\?(?:include|ifdef|ifndef|ifeval|endif)::/
const BlockMacroRx = /^(\w[\w-]*)::(\S*?)\[(.*)\]$/
const BlockAttributeLineRx = /^\[(.+)\]$/
const BlockAnchorRx = /^\[\[.+\]\]$/
const VerbatimDelimiterRx = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,}|```.*)$/
const UrlSchemeRx = /^(?:https?|ftp|irc|file):\/\//
const UrlMacroNames = new Set(['http', 'https', 'ftp', 'irc', 'file'])
// name:target[attrlist], where the name can also be a URL scheme (https://example.org[text])
// (the attrlist can continue on the next line, and Asciidoctor needs no boundary before the name of a macro)
const InlineMacroRx = /(?<![a-z0-9\\{}$-])([a-z][\w-]*):(?!:)((?:[^\s[\]{}]|\{\w[\w-]*\})*)\[((?:[^\]\\]|\\.)*)(?:\]|$)/gi
// link:{target} or xref:{target} with no attrlist: the brackets, if any, come from the value
const OpenMacroRx = /(?<![a-z0-9\\{}-])(link|xref|image|mailto|footnote|kbd|btn|menu|icon|stem):((?:[^\s[\]{}]|\{\w[\w-]*\})+)(?![^\s[\]]*\[)/g
const BareUrlRx = /(?:https?|ftp|irc|file):\/\/(?:[^\s[\]<>{}]|\{\w[\w-]*\})+/g
const XrefRx = /<<((?:[^>,{}]|\{\w[\w-]*\})*)(?:,([^>]*))?>>/g
const InlineAnchorRx = /\[\[([^\]]*)\]\]|\[([#.%][^\]]*)\](?=[#*_`])/g
// a token that starts with a reference and ends with a boxed attrlist: the macro, if any, comes from the value
const ReferenceLedRx = /(?<![\w/:.@=}{$\\+~%?&#-])((?:\{\w[\w-]*\})(?:[^\s[\]])*)\[((?:[^\]\\]|\\.)*)(?:\]|$)/g
const CodeSpanRx = /`[^`]+`/g
const CommentLineRx = /^\/\/(?!\/)/
// passthroughs are extracted before the attributes substitution, so a reference in a passthrough isn't resolved
const PassthroughRx = /\+\+\+.*?\+\+\+|\+\+.*?\+\+|pass:(?:[a-z]+(?:,[a-z-]+)*)?\[(?:[^\]\\]|\\.)*\]|(?<![\w;:\\+])\+(?:\S|\S.*?\S)\+(?![\w+])/g

// character replacement attributes (lib/asciidoctor.rb, DEFAULT_ATTRIBUTES and INTRINSIC_ATTRIBUTES)
const CHARACTER_ATTRIBUTES = new Set([
  'blank', 'empty', 'sp', 'nbsp', 'zwsp', 'wj', 'apos', 'quot', 'lsquo', 'rsquo', 'ldquo', 'rdquo', 'deg', 'plus',
  'brvbar', 'vbar', 'amp', 'lt', 'gt', 'startsb', 'endsb', 'caret', 'asterisk', 'tilde', 'backslash', 'backtick',
  'two-colons', 'two-semicolons', 'cpp', 'pp',
])
// the ones whose value is the formatting mark itself, not a character reference like {plus} (&#43;)
const MARK_ATTRIBUTES = new Set(['asterisk', 'caret', 'tilde', 'backtick'])
const BRACKET_ATTRIBUTES = new Set(['startsb', 'endsb'])
// a constrained span that ends right before a reference, or starts right after it (lib/asciidoctor.rb, QUOTE_SUBS)
const SpanBeforeRx = /(?:^|[^\w;:}])(?:\[[^\]]+\])?([*_`#])(?:\S|\S.*?\S)\1$/
const SpanAfterRx = /^([*_`#])(?!\1)(?:\S|\S.*?\S)\1(?!\w)/
const INTRINSIC_ATTRIBUTES = new Set([
  'asciidoctor-version', 'backend', 'basebackend', 'docdate', 'docdatetime', 'docdir', 'docfile', 'docfilesuffix',
  'docname', 'doctime', 'doctitle', 'doctype', 'docyear', 'filetype', 'localdate', 'localdatetime', 'localtime',
  'localyear', 'outdir', 'outfile', 'outfilesuffix', 'safe-mode-level', 'safe-mode-name', 'user-home', 'imagesdir',
  'iconsdir', 'stylesdir', 'lang', 'leveloffset', 'revnumber', 'revdate', 'revremark', 'author', 'email', 'authors',
  'firstname', 'middlename', 'lastname', 'authorinitials', 'description', 'keywords', 'page-component-name',
  'page-component-version', 'page-component-display-version', 'page-component-title', 'page-version', 'page-module',
  'page-relative-src-path', 'page-origin-url', 'page-origin-branch', 'page-origin-refname', 'site-url', 'site-title',
  'attachmentsdir', 'examplesdir', 'partialsdir', 'pagesdir', 'toc-title', 'sectnumlevels', 'toclevels',
  'version-label', 'last-update-label', 'chapter-label', 'figure-caption', 'table-caption', 'example-caption',
  'note-caption', 'tip-caption', 'warning-caption', 'important-caption', 'caution-caption', 'appendix-caption',
])
const UrlNameRx = /(?:^|[-_])(?:url|uri|link|links|href|www|site|website|repo|homepage)(?:$|[-_])|^(?:url|uri|link)|(?:url|uri|link)$/i

const POSITIONS = {
  text: 'in regular text, outside of any macro',
  'reference-led-token': 'at the start of a token that ends with a boxed attrlist, like {url}[text] or {url}/path[text]',
  'macro-name': 'the name of a macro, like {prefix}:target[text]',
  'macro-target': 'in the target of a macro that has a literal name, like link:{url}[text] or xref:{page}.adoc[]',
  'macro-target-open': 'in the target of a macro that has a literal name and no attrlist, like link:{target}',
  'url-target': 'in a URL that has a literal scheme, like https://{host}/path',
  'macro-attrlist': 'in the attrlist of an inline macro, like link:url[{text}]',
  'xref-target': 'in the target of an xref shorthand, like <<{id}>>',
  'xref-text': 'in the text of an xref shorthand, like <<id,{text}>>',
  'inline-anchor': 'in an inline anchor or the attrlist of a formatted span, like [[{id}]] or [.{role}]#text#',
  'block-attrlist': 'in a block attribute line, like [source,{lang}]',
  'block-anchor': 'in a block anchor, like [[{id}]]',
  'block-macro-target': 'in the target of a block macro, like image::{dir}/a.png[]',
  'block-macro-attrlist': 'in the attrlist of a block macro, like image::a.png[{alt}]',
  directive: 'in a preprocessor directive (see SDR-10)',
}

const IMPACTS = {
  // the structure comes from the value: not possible in the static model
  'url-macro-from-value': 'BREAKS: {url}[text] or {url}/path[text], the value starts with a URL scheme (rewrite as link:{url}[text])',
  'url-macro-from-value-probable': 'BREAKS (probably): same form, the attribute is defined outside the documents',
  'macro-from-value': 'BREAKS: {ref}[text], the value starts with a macro name like xref: or link: (move the macro name out of the value)',
  'macro-name-from-value': 'BREAKS: {name}:target[text], the name of the macro comes from the value',
  'bare-url-with-suffix': 'BREAKS: {url}/path with no attrlist, the value starts with a URL scheme (rewrite as link:{url}/path[])',
  'bare-url-with-suffix-probable': 'BREAKS (probably): same form, the attribute is defined outside the documents and its name looks like a URL',
  'attrlist-from-value': 'BREAKS: the value adds attributes to an attrlist (it contains a named attribute, or it is the whole attrlist and contains a comma)',
  'attrlist-in-target-value': 'BREAKS: link:{target} with no attrlist, the value contains the attrlist',
  'unbalanced-value': 'BREAKS: the value contains an unbalanced bracket or xref mark, completed by the text around the reference',
  // the value is a complete piece of inline syntax: possible if the value is parsed on its own
  'bare-url-value': 'VALUE: {url} alone, the value is a URL that becomes a link',
  'bare-url-value-probable': 'VALUE (probably): {url} alone, the attribute is defined outside the documents and its name looks like a URL',
  'macro-in-value': 'VALUE: the value contains a complete macro or xref',
  'url-in-value': 'VALUE: the value contains a URL in the middle of some text',
  'email-in-value': 'VALUE: the value contains an email address that becomes a link',
  'replacement-in-value': 'VALUE: the value contains a typographic replacement such as (C), -- or ...',
  'apostrophe-in-value': 'VALUE: the value contains an apostrophe that becomes a curly apostrophe',
  'character-reference-in-value': 'VALUE: the value contains a character reference such as &#8203;',
  'pass-with-subs-value': 'VALUE: the value is a pass macro with substitutions, like pass:q[*bold*], applied where the attribute is defined',
  // same result
  'pass-value': 'same: the value is a pass macro with no substitution',
  'formatting-marks-in-value': 'same: the value contains formatting marks, which Asciidoctor does not interpret (SDR-5 does)',
  'plain-value': 'same: the value is plain text',
  'character-attribute': 'same: a character replacement attribute such as {nbsp} or {plus}',
  'intrinsic-attribute': 'same: an intrinsic attribute such as {docname}',
  'in-macro': 'same: in the target or the attrlist of a macro that is recognized without the value',
  'in-block-metadata': 'same: in a block attribute line, a block anchor or a block macro, with a value that fits in one slot',
  'reference-led-plain': 'same: {ref}[text] where the value is plain text, so there is no macro',
  'url-not-linked': 'same: the value is a URL, but the reference is glued to the text before it, so it is not a link',
  // unknown
  placeholder: 'same (probably): an attribute that is not defined in the documents, in a form that is not a reference (${name}, /{id}, {3}, LaTeX, or in a code span)',
  'unknown-value': 'UNKNOWN: the attribute is defined outside the documents (CLI, build or Antora configuration, or undefined)',
  directive: 'out of scope: preprocessor directive (SDR-10)',
}

const VERDICTS = {
  breaks: 'the syntax around the reference comes from the value, so the document has to be rewritten',
  'breaks-probably': 'same, but the value is not in the documents and is guessed from the name of the attribute',
  'needs-value-parsing': 'same result only if the value is parsed as inline content on its own',
  'needs-value-parsing-probably': 'same, but the value is not in the documents and is guessed from the name of the attribute',
  same: 'same result whether the value is parsed or inserted as text',
  unknown: 'the value is not in the documents, and the form of the reference does not tell',
  'out-of-scope': 'preprocessor directive (SDR-10)',
}

const SDR5 = {
  'formatting-marks-in-value': 'CHANGES: the value contains formatting marks, literal in Asciidoctor and formatted once the value is replaced before parsing',
  'span-lost-after-reference': 'CHANGES: *bold*{ref}, the span is no longer recognized since the value starts with a word character',
  'span-lost-after-reference-probable': 'CHANGES (probably): *bold*{ref}, the attribute is defined outside the documents',
  'span-gained-before-reference': 'CHANGES: {ref}*bold*, not a span in Asciidoctor (a closing brace cannot precede a constrained mark), recognized since the value ends with a character that can',
  'mark-attribute-twice': 'CHANGES (probably): an attribute whose value is a formatting mark ({asterisk}, {caret}, {tilde}, {backtick}, or defined in the documents), used twice on the line',
  'mark-attribute': 'AT RISK: an attribute whose value is a formatting mark, used once on the line',
  'bracket-attribute': 'AT RISK: {startsb} or {endsb}, whose value is a square bracket',
  'backslash-attribute': 'AT RISK: {backslash}, whose value would escape the character that follows',
  'empty-next-to-mark': 'CHANGES (probably): {empty} or {blank} glued to a formatting mark or between word characters, to prevent the markup from being recognized',
  'passthrough-in-value': 'UNSPECIFIED: the value contains an inline passthrough, which Asciidoctor does not process since passthroughs are extracted first',
}

const verdictOf = (impact) => {
  if (impact === 'directive') return 'out-of-scope'
  const text = IMPACTS[impact]
  if (text.startsWith('BREAKS (probably)')) return 'breaks-probably'
  if (text.startsWith('BREAKS')) return 'breaks'
  if (text.startsWith('VALUE (probably)')) return 'needs-value-parsing-probably'
  if (text.startsWith('VALUE')) return 'needs-value-parsing'
  if (text.startsWith('UNKNOWN')) return 'unknown'
  return 'same'
}

const mask = (text, rx) => text.replace(rx, (m) => '\0'.repeat(m.length))

function references (text) {
  const found = []
  for (const m of text.matchAll(AttributeReferenceRx)) {
    if (!m[1]) found.push({ name: m[2].toLowerCase(), start: m.index, end: m.index + m[0].length })
  }
  return found
}

/**
 * Returns the references of a line of regular text, with their position in the inline syntax.
 */
export function scanInline (line) {
  const text = mask(line, PassthroughRx)
  const refs = references(text)
  if (!refs.length) return []
  const spans = []
  const add = (start, length, position, extra) => length > 0 && spans.push({ start, end: start + length, position, ...extra })
  for (const m of text.matchAll(InlineMacroRx)) {
    const url = UrlMacroNames.has(m[1].toLowerCase())
    const targetStart = m.index + m[1].length + 1
    add(targetStart, m[2].length, url ? 'url-target' : 'macro-target', { macro: m[1].toLowerCase() })
    add(targetStart + m[2].length + 1, m[3].length, 'macro-attrlist', { macro: m[1].toLowerCase(), attrlist: m[3] })
  }
  for (const m of text.matchAll(OpenMacroRx)) add(m.index + m[1].length + 1, m[2].length, 'macro-target-open', { macro: m[1] })
  for (const m of text.matchAll(BareUrlRx)) add(m.index, m[0].length, 'url-target')
  for (const m of text.matchAll(XrefRx)) {
    add(m.index + 2, m[1].length, 'xref-target')
    if (m[2]) add(m.index + 2 + m[1].length + 1, m[2].length, 'xref-text')
  }
  for (const m of text.matchAll(InlineAnchorRx)) add(m.index, m[0].length, 'inline-anchor')
  const led = []
  for (const m of text.matchAll(ReferenceLedRx)) {
    led.push({ start: m.index, end: m.index + m[1].length, token: m[1] })
    add(m.index + m[1].length + 1, m[2].length, 'macro-attrlist', { macro: 'reference-led', attrlist: m[2] })
  }
  const math = /(?:stem|latexmath|asciimath):\[|\\[a-z]+\{|\$/i.test(text)
  const code = [...text.matchAll(CodeSpanRx)].map((m) => ({ start: m.index, end: m.index + m[0].length }))
  return refs.map((ref) => {
    const record = { name: ref.name, prev: text[ref.start - 1] ?? '', next: text[ref.end] ?? '' }
    if (code.some((c) => ref.start > c.start && ref.end < c.end)) record.code = true
    if (!math) {
      // the marks before the reference go by pairs, otherwise the last one opens a span instead of closing one
      const paired = (mark) => (text.slice(0, ref.start).split(mark).length - 1) % 2 === 0
      const before = SpanBeforeRx.exec(text.slice(0, ref.start))
      if (before && text[ref.start - 2] !== before[1] && paired(before[1])) record.afterSpan = true
      const after = SpanAfterRx.exec(text.slice(ref.end))
      if (after && paired(after[1])) record.beforeSpan = true
    }
    if (refs.filter((r) => r.name === ref.name).length > 1) record.twice = true
    // the first span wins: macros with a literal name are recognized whatever the value is
    const span = spans.find((s) => ref.start >= s.start && ref.end <= s.end)
    const token = led.find((t) => ref.start >= t.start && ref.end <= t.end)
    if (span && !(token && span.macro === 'reference-led' && span.position !== 'macro-attrlist')) {
      const whole = span.position === 'macro-attrlist' && span.attrlist.trim() === text.slice(ref.start, ref.end)
      return { ...record, position: span.position, macro: span.macro, whole }
    }
    if (token) {
      const first = ref.start === token.start
      // {prefix}:target[text]
      if (first && /^\{[\w-]+\}:[^\s/]/.test(token.token)) return { ...record, position: 'macro-name', first }
      return { ...record, position: 'reference-led-token', first }
    }
    return { ...record, position: 'text' }
  })
}

/**
 * Returns the references of a document, one record per reference, skipping the verbatim blocks.
 */
export function extractDocument (lines) {
  const records = []
  // the attributes defined in the document take precedence over the ones defined elsewhere in the repository
  const local = new Map()
  const push = (idx, found) => records.push(...found.map((record) => ({ line: idx + 1, record: { ...record, local } })))
  const read = entryReader((name, value) => (local.get(name) ?? local.set(name, new Set()).get(name)).add(value))
  let verbatim
  for (const [idx, line] of lines.entries()) {
    read(line)
    if (verbatim) {
      if (line === verbatim || (verbatim.startsWith('```') && line === '```')) verbatim = undefined
      continue
    }
    if (VerbatimDelimiterRx.test(line)) {
      verbatim = line
      continue
    }
    if (!line.includes('{') || CommentLineRx.test(line)) continue
    // the value of an attribute entry is resolved where the attribute is defined, see valuesOf
    if (AttributeEntryRx.test(line)) continue
    const refs = references(line)
    const macro = BlockMacroRx.exec(line)
    const attrlist = BlockAttributeLineRx.exec(line)
    if (DirectiveRx.test(line)) {
      push(idx, refs.map((r) => ({ name: r.name, position: 'directive' })))
    } else if (BlockAnchorRx.test(line)) {
      push(idx, refs.map((r) => ({ name: r.name, position: 'block-anchor' })))
    } else if (macro) {
      const targetEnd = macro[1].length + 2 + macro[2].length
      push(idx, refs.map((r) => r.start < targetEnd
        ? { name: r.name, position: 'block-macro-target', macro: macro[1] }
        : { name: r.name, position: 'block-macro-attrlist', macro: macro[1], whole: macro[3].trim() === line.slice(r.start, r.end) }))
    } else if (attrlist && !/^\[[^\]]*\][#*_`]/.test(line)) {
      push(idx, refs.map((r) => ({ name: r.name, position: 'block-attrlist', whole: attrlist[1].trim() === line.slice(r.start, r.end) })))
    } else {
      push(idx, scanInline(line))
    }
  }
  return records
}

const QuotesRx = /(?:^|[^\w&;:}])([*_`#])(?:\S|\S.*?\S)\1(?!\w)|\*\*.+?\*\*|__.+?__|``.+?``|##.+?##|\^\S+?\^|~\S+?~/
const MacroInValueRx = /(?:^|[^\w\\])(?:[a-z][\w-]*:(?!\/\/)\S*?\[[^\]]*\]|(?:https?|ftp|irc|file):\/\/[^\s[\]]+\[[^\]]*\]|<<[^>]+>>|\[\[[^\]]+\]\])/i
const ReplacementRx = /\((?:C|R|TM)\)|(?:^|\s)--(?:\s|$)|\w--\w|\.\.\.|->|=>|<-|<=/

/**
 * Describes a value as it's written in an attribute entry.
 */
export function valueKinds (raw) {
  const kinds = new Set()
  const pass = AttributeEntryPassMacroRx.exec(raw)
  if (pass) return kinds.add(pass[1] ? 'pass-subs' : 'pass')
  const value = raw
  if (value === '') return kinds.add('empty')
  if (/^\w/.test(value)) kinds.add('starts-word')
  if (!/[\w;:}]$/.test(value)) kinds.add('ends-open')
  if (/^[^\w\s]+$/.test(value) && /[*_`#^~]/.test(value)) kinds.add('mark-only')
  if (/\+\+.+?\+\+|(?:^|[^\w;:\\+])\+\S(?:.*?\S)?\+(?![\w+])|pass:[a-z,]*\[/.test(value)) kinds.add('passthrough')
  if (/^\{\w[\w-]*\}/.test(value)) kinds.add('unresolved-start')
  if (UrlSchemeRx.test(value)) kinds.add('url-start')
  if (/^(?:link|xref|mailto|image|footnote|kbd|btn|menu|icon):\S/.test(value) && !/\[[^\]]*\]$/.test(value)) kinds.add('macro-start')
  const brackets = (value.match(/\[/g)?.length ?? 0) - (value.match(/\]/g)?.length ?? 0)
  if (brackets !== 0 || (value.includes('<<') !== value.includes('>>'))) kinds.add('unbalanced')
  if (MacroInValueRx.test(value)) kinds.add('macro')
  else if (/^(?:https?|ftp|irc|file):\/\/[^\s[\]]+$/.test(value)) kinds.add('url')
  else if (/(?:^|[\s>()[\];"'])(?:https?|ftp|irc|file):\/\/\S/.test(value)) kinds.add('url-inside')
  if (/\w[\w.%+-]*@[a-z0-9][\w.-]*\.[a-z]{2,5}\b/i.test(value) && !kinds.has('url') && !kinds.has('url-start')) kinds.add('email')
  if (QuotesRx.test(value)) kinds.add('quotes')
  if (ReplacementRx.test(value)) kinds.add('replacement')
  if (/\w'\w/.test(value)) kinds.add('apostrophe')
  if (/&(?:#\d{2,6}|#x[\da-f]{2,5}|[a-z][a-z]+\d{0,2});/i.test(value)) kinds.add('character-reference')
  if (/(?:^|,)\s*[\w-]+=/.test(value)) kinds.add('named-attribute')
  if (value.includes(',')) kinds.add('comma')
  if (/\{\w[\w-]*\}/.test(value)) kinds.add('unresolved-reference')
  return kinds
}

/**
 * Returns a function that reads the lines of a document and reports its attribute entries.
 * A value that ends with a backslash (or with a plus, the legacy form) continues on the next line.
 */
export function entryReader (report) {
  let pending
  return (line) => {
    if (pending) {
      const more = / [\\+]$/.test(line)
      pending.value += ` ${(more ? line.slice(0, -2) : line).trim()}`
      if (!more) {
        report(pending.name, pending.value)
        pending = undefined
      }
      return
    }
    const m = AttributeEntryRx.exec(line)
    if (!m || m[1].includes('!')) return
    const name = m[1].toLowerCase()
    const value = m[2] ?? ''
    if (/ [\\+]$/.test(value)) pending = { name, value: value.slice(0, -2).trimEnd() }
    else report(name, value)
  }
}

// The values of an attribute, with the references they contain resolved (first definition).
function valuesOf (name, local, ctx, depth = 0) {
  const raw = local?.get(name) ?? ctx.definitions.get(name)
  if (!raw) return undefined
  if (depth > 4) return [...raw]
  return [...raw].map((value) => value.replace(AttributeReferenceRx, (match, escaped, ref) => {
    if (escaped) return match
    const nested = ref.toLowerCase() === name ? undefined : valuesOf(ref.toLowerCase(), local, ctx, depth + 1)
    return nested?.[0] ?? match
  }))
}

const localKinds = new WeakMap()

function kindsOf (name, local, ctx) {
  // an attribute defined elsewhere is resolved once per repository, without the attributes of the document
  if (!local?.has(name)) local = undefined
  const cache = local ? (localKinds.get(local) ?? localKinds.set(local, new Map()).get(local)) : ctx.kinds
  if (cache.has(name)) return cache.get(name)
  const values = valuesOf(name, local, ctx)
  const kinds = values && new Set(values.flatMap((v) => [...valueKinds(v)]))
  cache.set(name, kinds)
  return kinds
}

const URL_SUFFIX = /[\w/#?&=%~@{-]/
// what can't stand before a URL for it to be recognized (the opposite of the lead of Asciidoctor's InlineLinkRx)
const GLUED = /[\w/:.@=}\\+~%?&#-]/

function impactOf (record, kinds) {
  const { position, name } = record
  if (position === 'directive') return 'directive'
  const urlName = UrlNameRx.test(name)
  // a value that starts with a reference to an attribute defined outside the documents tells nothing
  const known = kinds !== undefined && !kinds.has('unresolved-start')
  const has = (kind) => known && kinds.has(kind)
  // ${name}, %{name} or {{name}} with an attribute that is not defined in the documents,
  // also a path parameter (/{id}), a quantifier ({3}), LaTeX (\frac{a}{b}, x_{i}, x^{2}) or a reference in a code span
  const placeholder = !known && (/[$%{#/^_@\\]/.test(record.prev) || record.next === '}' || record.code || /^(?:\d+|\w)$/.test(name))
  if (position === 'macro-name') return 'macro-name-from-value'
  if (position === 'reference-led-token') {
    if (!record.first) return 'in-macro'
    if (has('url-start')) return 'url-macro-from-value'
    if (has('macro-start')) return 'macro-from-value'
    if (known) return CHARACTER_ATTRIBUTES.has(name) ? 'character-attribute' : 'reference-led-plain'
    if (CHARACTER_ATTRIBUTES.has(name)) return 'character-attribute'
    // the boxed attrlist only makes sense if the value starts a macro
    return 'url-macro-from-value-probable'
  }
  if (position === 'macro-target-open') return has('unbalanced') || has('macro') ? 'attrlist-in-target-value' : 'in-macro'
  if (position === 'macro-attrlist' || position === 'block-macro-attrlist' || position === 'block-attrlist') {
    // the text of a link or an xref is only parsed as an attrlist when it contains a named attribute (substitutors.rb)
    const positional = position !== 'macro-attrlist' || record.macro === 'image' || record.macro === 'icon'
    if (has('named-attribute') || (record.whole && positional && has('comma'))) return 'attrlist-from-value'
    if (!known && record.whole && position === 'block-attrlist' && !CHARACTER_ATTRIBUTES.has(name) && !INTRINSIC_ATTRIBUTES.has(name)) return 'unknown-value'
    return position === 'macro-attrlist' ? 'in-macro' : 'in-block-metadata'
  }
  if (position === 'block-macro-target' || position === 'block-anchor') return 'in-block-metadata'
  if (position !== 'text') return 'in-macro'
  // regular text
  if (CHARACTER_ATTRIBUTES.has(name)) return 'character-attribute'
  const glued = GLUED.test(record.prev)
  const suffix = URL_SUFFIX.test(record.next)
  if (!known) {
    if (INTRINSIC_ATTRIBUTES.has(name)) return 'intrinsic-attribute'
    if (placeholder) return 'placeholder'
    if (urlName && !glued && !record.code) return suffix ? 'bare-url-with-suffix-probable' : 'bare-url-value-probable'
    return 'unknown-value'
  }
  if (has('unbalanced')) return 'unbalanced-value'
  if (has('url-start') && (has('url') || suffix)) {
    if (glued) return 'url-not-linked'
    return suffix ? 'bare-url-with-suffix' : 'bare-url-value'
  }
  if (has('macro')) return 'macro-in-value'
  if (has('pass-subs')) return 'pass-with-subs-value'
  if (has('url-inside') || has('url-start')) return 'url-in-value'
  if (has('email') && !/[:/]/.test(record.prev)) return 'email-in-value'
  if (has('character-reference')) return 'character-reference-in-value'
  if (has('replacement')) return 'replacement-in-value'
  if (has('apostrophe')) return 'apostrophe-in-value'
  if (has('pass')) return 'pass-value'
  if (has('quotes')) return 'formatting-marks-in-value'
  return 'plain-value'
}

const INLINE_CONTENT = new Set(['text', 'macro-attrlist', 'xref-text'])

function sdr5Of (record, kinds) {
  const { position, name } = record
  if (!INLINE_CONTENT.has(position)) return []
  const found = []
  const character = CHARACTER_ATTRIBUTES.has(name)
  if (MARK_ATTRIBUTES.has(name) || (!character && kinds?.has('mark-only'))) found.push(record.twice ? 'mark-attribute-twice' : 'mark-attribute')
  if (BRACKET_ATTRIBUTES.has(name)) found.push('bracket-attribute')
  if (name === 'backslash') found.push('backslash-attribute')
  if (name === 'empty' || name === 'blank') {
    const mark = /[*_`#^~+]/
    if (mark.test(record.prev) || mark.test(record.next) || (/\w/.test(record.prev) && /\w/.test(record.next))) found.push('empty-next-to-mark')
  }
  if (character) return found
  const known = kinds !== undefined && !kinds.has('unresolved-start')
  if (kinds?.has('quotes')) found.push('formatting-marks-in-value')
  if (kinds?.has('passthrough')) found.push('passthrough-in-value')
  if (record.afterSpan) {
    if (known && kinds.has('starts-word')) found.push('span-lost-after-reference')
    else if (!known && !record.code) found.push('span-lost-after-reference-probable')
  }
  if (record.beforeSpan && known && kinds.has('ends-open')) found.push('span-gained-before-reference')
  return found
}

export function classify (record, ctx = { definitions: new Map(), kinds: new Map() }) {
  const kinds = kindsOf(record.name, record.local, ctx)
  const impact = impactOf(record, kinds)
  const verdict = verdictOf(impact)
  const changed = verdict !== 'same' && verdict !== 'out-of-scope' && verdict !== 'unknown'
  return {
    verdict,
    impact,
    position: record.position,
    sdr5: sdr5Of(record, kinds),
    attribute: changed ? `${record.name} (${impact})` : undefined,
  }
}

export default {
  name: 'attribute-references',
  description: 'Attribute references whose value contributes to the syntax around them (what a static model, with no inline preprocessor, would change)',
  dimensions: [
    { key: 'verdict', title: 'Verdict in the static model', describe: (v) => VERDICTS[v] },
    { key: 'impact', title: 'Cases', describe: (v) => IMPACTS[v] },
    { key: 'position', title: 'Position of the reference', describe: (v) => POSITIONS[v] },
    { key: 'sdr5', title: 'References that the inline preprocessor of SDR-5 changes (and a static model does not)', describe: (v) => SDR5[v] },
    { key: 'attribute', title: 'Attributes of the references that change' },
  ],
  matrices: [{ title: 'Position × verdict', rows: 'position', cols: 'verdict', rowOrder: Object.keys(POSITIONS), colOrder: Object.keys(VERDICTS) }],
  createContext: () => ({ definitions: new Map(), kinds: new Map() }),
  observe (line, ctx) {
    ctx.read ??= entryReader((name, value) => (ctx.definitions.get(name) ?? ctx.definitions.set(name, new Set()).get(name)).add(value))
    ctx.read(line)
  },
  extractDocument,
  classify,
}
