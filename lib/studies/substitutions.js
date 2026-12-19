// Measures where documents choose the substitutions themselves: the pass macro with substitutions, in the text
// or around the value of an attribute entry, and the subs attribute on a block.
// SDR-5 replaces the substitutions with a grammar, so these are the places where an author relies on them by name.

// Asciidoctor's InlinePassMacroRx, restricted to the pass macro, and AttributeEntryPassMacroRx (lib/asciidoctor/rx.rb)
const InlinePassMacroRx = /(\\)?pass:([a-z]+(?:,[a-z-]+)*)?\[((?:[^\]\\]|\\.)*)\]/g
const AttributeEntryRx = /^:(!?\w[^:]*?!?):(?:[ \t]+(.*))?$/
const AttributeEntryPassMacroRx = /^pass:([a-z]+(?:,[a-z-]+)*)?\[(.*)\]$/
const BlockAttributeLineRx = /^\[(.+)\]$/
const SubsAttributeRx = /(?:^|,)\s*subs\s*=\s*(?:"([^"]*)"|'([^']*)'|([^,\]]*))/
const VerbatimDelimiterRx = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,}|```.*)$/
const CommentLineRx = /^\/\/(?!\/)/

// lib/asciidoctor/substitutors.rb, SUB_GROUPS, SUB_HINTS and SUB_OPTIONS
const NORMAL = ['specialchars', 'quotes', 'attributes', 'replacements', 'macros', 'post_replacements']
const GROUPS = { none: [], normal: NORMAL, n: NORMAL, verbatim: ['specialchars', 'callouts'], v: ['specialchars'], specialchars: ['specialchars'] }
const ALIASES = { a: 'attributes', m: 'macros', q: 'quotes', r: 'replacements', c: 'specialchars', p: 'post_replacements', specialcharacters: 'specialchars' }
const KNOWN = new Set([...NORMAL, 'callouts'])
const SHORT = { specialchars: 'c', quotes: 'q', attributes: 'a', replacements: 'r', macros: 'm', post_replacements: 'p', callouts: 'callouts' }
const ORDER = [...NORMAL, 'callouts']

// what the block is, from its style or from the line that follows the block attribute lines
const DELIMITERS = [[/^-{4,}$/, 'listing'], [/^```/, 'listing'], [/^\.{4,}$/, 'literal'], [/^\+{4,}$/, 'pass'], [/^={4,}$/, 'example'], [/^\*{4,}$/, 'sidebar'], [/^_{4,}$/, 'quote'], [/^--$/, 'open'], [/^[|!,:]={3,}$/, 'table']]
const STYLES = { source: 'listing', listing: 'listing', literal: 'literal', pass: 'pass', verse: 'verse', quote: 'quote', example: 'example', sidebar: 'sidebar', stem: 'pass', latexmath: 'pass', asciimath: 'pass' }
const VERBATIM = new Set(['listing', 'literal'])

/**
 * Resolves a list of substitutions as Asciidoctor does, and returns them in the order they are applied.
 * A block accepts the incremental form (+quotes, attributes+, -callouts), applied to its default substitutions.
 */
export function resolveSubs (spec, defaults) {
  let subs
  const invalid = []
  for (let key of spec.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean)) {
    let operation
    if (defaults) {
      if (key.startsWith('+')) [operation, key] = ['append', key.slice(1)]
      else if (key.startsWith('-')) [operation, key] = ['remove', key.slice(1)]
      else if (key.endsWith('+')) [operation, key] = ['prepend', key.slice(0, -1)]
    }
    const resolved = GROUPS[key] ?? [ALIASES[key] ?? key]
    if (!GROUPS[key] && !KNOWN.has(resolved[0])) {
      invalid.push(key)
      continue
    }
    if (operation) subs ??= [...defaults]
    else subs ??= []
    if (operation === 'remove') subs = subs.filter((s) => !resolved.includes(s))
    else subs.push(...resolved)
  }
  const applied = ORDER.filter((s) => (subs ?? defaults ?? []).includes(s))
  return { subs: applied, invalid }
}

const label = (subs) => (subs.length === NORMAL.length && NORMAL.every((s) => subs.includes(s)) ? 'normal' : subs.map((s) => SHORT[s]).join(',') || 'none')

function blockContext (lines, idx, attrlist) {
  const style = /^\s*([a-z]+)/i.exec(attrlist)?.[1].toLowerCase()
  if (STYLES[style]) return STYLES[style]
  for (let i = idx + 1; i < lines.length; i++) {
    const line = lines[i]
    if (BlockAttributeLineRx.test(line) || /^\.[^\s.]/.test(line)) continue
    if (line === '') return 'unknown'
    return DELIMITERS.find(([rx]) => rx.test(line))?.[1] ?? (/^ /.test(line) ? 'literal' : 'paragraph')
  }
  return 'unknown'
}

export function extractDocument (lines) {
  const records = []
  let verbatim
  for (const [idx, line] of lines.entries()) {
    if (verbatim) {
      if (line === verbatim || (verbatim.startsWith('```') && line === '```')) verbatim = undefined
      continue
    }
    const attrlist = BlockAttributeLineRx.exec(line)?.[1]
    const spec = attrlist && SubsAttributeRx.exec(attrlist)
    if (spec) records.push({ line: idx + 1, record: { usage: 'block-subs', spec: spec[1] ?? spec[2] ?? spec[3], context: blockContext(lines, idx, attrlist) } })
    if (VerbatimDelimiterRx.test(line)) {
      verbatim = line
      continue
    }
    if (CommentLineRx.test(line) || !line.includes('pass:')) continue
    const entry = AttributeEntryRx.exec(line)
    const pass = entry && AttributeEntryPassMacroRx.exec(entry[2] ?? '')
    if (pass) {
      records.push({ line: idx + 1, record: { usage: 'attribute-entry-pass', spec: pass[1] ?? '', content: pass[2] } })
      continue
    }
    for (const m of line.matchAll(InlinePassMacroRx)) {
      if (!m[1]) records.push({ line: idx + 1, record: { usage: entry ? 'pass-in-attribute-value' : 'inline-pass', spec: m[2] ?? '', content: m[3] } })
    }
  }
  return records
}

const USAGES = {
  'inline-pass': 'the pass macro in the text, like pass:q[*bold*] (the substitutions are applied where the macro is)',
  'attribute-entry-pass': 'the pass macro around the whole value of an attribute entry (the substitutions are applied where the attribute is defined)',
  'pass-in-attribute-value': 'the pass macro inside the value of an attribute entry (the value keeps the macro, which is not processed where the attribute is referenced)',
  'block-subs': 'the subs attribute on a block',
}

const EFFECTS = {
  'pass-none': 'pass:[...], a passthrough with no substitution: a protected span in SDR-5',
  'pass-specialchars': 'pass:c[...], text that is not interpreted: the same as an inline literal passthrough (+...+)',
  'pass-normal': 'pass:n[...], or all the substitutions: the content is regular text',
  'pass-attributes': 'pass:a[...], raw output with the attribute references resolved',
  'pass-attributes-specialchars': 'pass:c,a[...], uninterpreted text with the attribute references resolved',
  'pass-quotes': 'pass:q[...] or pass:c,q[...], formatting marks only (with or without the special characters)',
  'pass-macros': 'the macros, without the formatting marks',
  'pass-other': 'another selection of substitutions',
  'pass-invalid': 'a substitution that Asciidoctor does not know',
  'verbatim-default': 'a verbatim block with the substitutions it already has',
  'verbatim-attributes': 'a verbatim block with the attribute references resolved (subs="attributes" alone also stops escaping the special characters)',
  'verbatim-quotes': 'a verbatim block with formatting marks (and maybe attribute references)',
  'verbatim-macros': 'a verbatim block with macros (and maybe formatting marks or attribute references)',
  'verbatim-normal': 'a verbatim block with all the substitutions',
  'verbatim-none': 'a verbatim block with no substitution, so the special characters are not escaped',
  'verbatim-other': 'a verbatim block with another selection (replacements, or no callouts)',
  'regular-reduced': 'a paragraph or another non-verbatim block with fewer substitutions than normal',
  'regular-normal': 'a paragraph or another non-verbatim block with the normal substitutions',
  'pass-block': 'a passthrough block with substitutions',
  'unknown-block': 'a block whose kind the study could not find',
  'block-invalid': 'a substitution that Asciidoctor does not know, or a value that contains an attribute reference',
}

function passEffect (subs) {
  const has = (s) => subs.includes(s)
  if (!subs.length) return 'pass-none'
  if (subs.length === NORMAL.length) return 'pass-normal'
  if (subs.length === 1 && has('specialchars')) return 'pass-specialchars'
  if (subs.length === 1 && has('attributes')) return 'pass-attributes'
  if (subs.length === 2 && has('attributes') && has('specialchars')) return 'pass-attributes-specialchars'
  if (has('macros')) return 'pass-macros'
  if (has('quotes')) return 'pass-quotes'
  return 'pass-other'
}

function blockEffect (subs, context) {
  const has = (s) => subs.includes(s)
  if (context === 'unknown') return 'unknown-block'
  if (context === 'pass') return 'pass-block'
  if (!VERBATIM.has(context)) return NORMAL.every(has) ? 'regular-normal' : 'regular-reduced'
  if (!subs.length) return 'verbatim-none'
  if (NORMAL.every(has)) return 'verbatim-normal'
  if (has('macros')) return 'verbatim-macros'
  if (has('quotes')) return 'verbatim-quotes'
  if (has('replacements') || has('post_replacements')) return 'verbatim-other'
  if (has('attributes')) return 'verbatim-attributes'
  return has('specialchars') && has('callouts') ? 'verbatim-default' : 'verbatim-other'
}

export function classify (record) {
  const block = record.usage === 'block-subs'
  if (block && record.spec.includes('{')) return { usage: record.usage, effect: 'block-invalid', 'block-subs': '(attribute reference)' }
  const defaults = block ? (VERBATIM.has(record.context) ? GROUPS.verbatim : record.context === 'pass' ? [] : NORMAL) : undefined
  const { subs, invalid } = resolveSubs(record.spec, defaults)
  if (invalid.length) return { usage: record.usage, effect: block ? 'block-invalid' : 'pass-invalid', [block ? 'block-subs' : record.usage]: '(invalid)' }
  return {
    usage: record.usage,
    effect: block ? blockEffect(subs, record.context) : passEffect(subs),
    [block ? 'block-subs' : record.usage]: block ? record.spec.replace(/\s+/g, '').toLowerCase() : label(subs),
    context: block ? record.context : undefined,
  }
}

export default {
  name: 'substitutions',
  description: 'Places where a document chooses the substitutions: the pass macro with substitutions and the subs attribute on a block',
  dimensions: [
    { key: 'usage', title: 'Usages', describe: (v) => USAGES[v] },
    { key: 'effect', title: 'What the author asks for', describe: (v) => EFFECTS[v] },
    { key: 'inline-pass', title: 'Substitutions of the pass macro in the text' },
    { key: 'attribute-entry-pass', title: 'Substitutions of the pass macro around the value of an attribute entry' },
    { key: 'pass-in-attribute-value', title: 'Substitutions of the pass macro inside the value of an attribute entry' },
    { key: 'block-subs', title: 'Values of the subs attribute' },
    { key: 'context', title: 'Blocks that have a subs attribute' },
  ],
  matrices: [{ title: 'Block × what the author asks for', rows: 'context', cols: 'effect' }],
  extractDocument,
  classify,
}
