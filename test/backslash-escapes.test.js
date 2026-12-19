import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runStudy } from '../lib/census.js'
import backslashEscapes, { analyzeLine, classify, escapedElement, extractDocument, formatExample } from '../lib/studies/backslash-escapes.js'

const fixtures = fileURLToPath(new URL('fixtures/backslash-escapes', import.meta.url))
// the element escaped by the first backslash of the text
const element = (text, options) => escapedElement(text, text.indexOf('\\'), options)
const changes = (text, context, ctx) => analyzeLine(text, context).map((record) => classify(record, ctx).change)

describe('backslash-escapes', () => {
  describe('escapedElement', () => {
    it('recognizes the formatting marks that Asciidoctor escapes', () => {
      assert.equal(element('a \\*word* b'), 'constrained-formatting')
      assert.equal(element('a \\_word_ b'), 'constrained-formatting')
      assert.equal(element('a \\`word` b'), 'constrained-formatting')
      assert.equal(element('a \\#word# b'), 'constrained-formatting')
      assert.equal(element('\\[role]*word*'), 'constrained-formatting')
      assert.equal(element('\\**word**'), 'unconstrained-formatting')
      assert.equal(element('a\\^b^ and a\\~b~'), 'superscript-subscript')
    })

    it('keeps the backslash when no span follows', () => {
      assert.equal(element('2 \\* 3'), undefined)
      assert.equal(element('2 \\* 3 * 4'), undefined)
      assert.equal(element('snake\\_case'), undefined)
      assert.equal(element('C:\\dir\\file'), undefined)
    })

    it('lets the leftmost span win', () => {
      // the backtick after the backslash closes the span that the first backtick opens
      assert.equal(element('`\\`, `"`, and `!`'), undefined)
      // the marks of an unconstrained span can't close a constrained one
      assert.equal(element('`\\*.example.org` and **DNS**.'), undefined)
    })

    it('recognizes the attribute references, with a backslash on either side', () => {
      assert.equal(element('\\{name}'), 'attribute-reference')
      assert.equal(element('{name\\}'), 'attribute-reference')
      assert.equal(element('\\{counter:name}'), 'attribute-reference')
      assert.equal(element('\\{not a name}'), undefined)
    })

    it('recognizes the macros', () => {
      assert.equal(element('\\image:a.png[]'), 'image-macro')
      assert.equal(element('\\link:a.html[A]'), 'link-macro')
      assert.equal(element('\\<<id>>'), 'xref')
      assert.equal(element('\\xref:a.adoc[A]'), 'xref')
      assert.equal(element('\\[[id]]'), 'anchor')
      assert.equal(element('\\footnote:[text]'), 'footnote-macro')
      assert.equal(element('\\((term))'), 'index-term')
      assert.equal(element('\\kbd:[Ctrl]'), 'ui-macro')
      assert.equal(element('\\stem:[x]'), 'stem-macro')
      assert.equal(element('\\user@example.org'), 'email')
      assert.equal(element('\\name:target[text]'), undefined)
    })

    it('recognizes the passthroughs', () => {
      assert.equal(element('\\+text+'), 'passthrough')
      assert.equal(element('\\++text++'), 'passthrough')
      assert.equal(element('\\pass:[text]'), 'passthrough')
    })

    it('recognizes a URL only after a character that Asciidoctor accepts before a URL', () => {
      assert.equal(element('\\https://example.org'), 'url')
      assert.equal(element('see \\https://example.org[here]'), 'url')
      assert.equal(element('`\\https://<host>/path`'), 'url')
      assert.equal(element('x\\https://example.org'), undefined)
      assert.equal(element('|\\https://example.org'), undefined)
      assert.equal(element('|\\https://example.org', { table: true }), 'url')
    })

    it('recognizes the replacements', () => {
      for (const text of ['\\(C)', '\\(TM)', '\\...', 'a \\-> b', 'a \\<= b', 'a \\-- b', 'a\\--b', "don\\'t", "\\`'"]) {
        assert.equal(element(text), 'replacement', text)
      }
      assert.equal(element('\\&amp;'), 'character-reference')
      assert.equal(element('\\&#169;'), 'character-reference')
      assert.equal(element("\\'quoted'"), undefined)
    })

    it('recognizes the escapes that depend on where the backslash is', () => {
      assert.equal(element('\\include::a.adoc[]'), 'directive')
      assert.equal(element('\\ifdef::a[]'), 'directive')
      assert.equal(element('see \\include::a.adoc[]'), undefined)
      assert.equal(element('a \\| b', { table: true }), 'cell-separator')
      assert.equal(element('a \\| b'), undefined)
      assert.equal(element('link:a.html[a \\] b]'), 'closing-bracket')
      assert.equal(element('<<id,a \\] b>>'), undefined)
      assert.equal(element('a \\] b'), undefined)
      assert.equal(element('[quote="a \\"b\\""]', { attrlist: true }), 'quoted-attribute-value')
    })
  })

  describe('analyzeLine', () => {
    it('returns nothing for a line without a backslash', () => {
      assert.deepEqual(analyzeLine('a *b* c'), [])
    })

    it('returns one record for each run of backslashes', () => {
      const records = analyzeLine('C:\\dir and \\\\server and \\*bold*')
      assert.deepEqual(records.map((r) => [r.index, r.run, r.next, r.today]), [[2, 1, 'd', 'kept'], [11, 2, 's', 'kept'], [24, 1, '*', 'removed']])
    })

    it('counts the two backslashes in front of an unconstrained pair or a passthrough as removed', () => {
      assert.deepEqual(analyzeLine('\\\\**a**').map((r) => [r.element, r.removed]), [['double-escape', 2]])
      assert.deepEqual(analyzeLine('\\\\++a++').map((r) => [r.element, r.removed]), [['double-escape', 2]])
      assert.deepEqual(analyzeLine('\\\\{name}').map((r) => [r.element, r.removed]), [['attribute-reference', 1]])
    })

    it('does not interpret the backslashes of a passthrough', () => {
      assert.deepEqual(analyzeLine('+\\*a*+ and pass:[\\*a*] and stem:[\\alpha]').map((r) => [r.context, r.today]), [['passthrough', 'kept'], ['passthrough', 'kept'], ['passthrough', 'kept']])
      assert.deepEqual(analyzeLine('pass:[a\\]b]').map((r) => r.element), ['closing-bracket'])
      // the cells are split before the passthroughs are extracted
      assert.deepEqual(analyzeLine('|+a \\| b+', 'table').map((r) => r.element), ['cell-separator'])
    })

    it('tells where a kept backslash comes from', () => {
      const shapes = (text) => analyzeLine(text).map((r) => r.shapes)
      assert.deepEqual(shapes('in C:\\dir\\.git'), [['windows-drive-path'], ['windows-drive-path']])
      assert.deepEqual(shapes('on \\\\server\\share'), [['unc-path'], ['path-like']])
      assert.deepEqual(shapes('a\\nb and \\n'), [['path-like'], ['escape-sequence']])
      assert.deepEqual(shapes('`\\d+`'), [['in-monospace']])
      assert.deepEqual(shapes('a \\name:target[text]'), [['macro-prefix']])
      assert.deepEqual(shapes('x\\https://example.org'), [['path-like', 'macro-prefix', 'url-after-text']])
      assert.deepEqual(shapes('\\foo'), [['line-start']])
      assert.deepEqual(shapes('2 \\* 3'), [['other']])
    })

    it('tells what a line would be without its leading backslash', () => {
      const block = (text, context) => analyzeLine(text, context)[0].block
      assert.equal(block('\\include::a.adoc[]'), 'directive')
      assert.equal(block('\\image::a.png[]'), 'block-macro')
      assert.equal(block('\\* item'), 'unordered-list-item')
      assert.equal(block('\\. item'), 'ordered-list-item')
      assert.equal(block('\\1. item'), 'ordered-list-item')
      assert.equal(block('\\= Title'), 'heading')
      assert.equal(block('\\.Title'), 'block-title')
      assert.equal(block('\\:name: value'), 'attribute-entry')
      assert.equal(block('\\----'), 'delimiter')
      assert.equal(block("\\'''"), 'break')
      assert.equal(block('\\[source]'), 'block-attribute-line')
      assert.equal(block('\\// comment'), 'comment')
      assert.equal(block('\\term:: text'), 'description-list-item')
      assert.equal(block('\\word'), 'none')
      assert.equal(block('  \\* item', 'literal-paragraph'), 'indented-unordered-list-item')
      assert.equal(block('a \\* b'), undefined)
    })

    it('only keeps the leading backslash of a line of a literal paragraph', () => {
      assert.deepEqual(analyzeLine('  \\* a C:\\dir', 'literal-paragraph').map((r) => r.index), [2])
      assert.deepEqual(analyzeLine('  a C:\\dir', 'literal-paragraph'), [])
    })

    it('reports the forms of an escaped description list item', () => {
      const dlist = (text) => analyzeLine(text).map((r) => r.dlist)
      assert.deepEqual(dlist('term\\:: text'), ['backslash-before-marker'])
      assert.deepEqual(dlist('term\\\\:: text'), ['double-backslash-before-marker'])
      assert.deepEqual(dlist('term:\\: text'), ['backslash-inside-marker'])
      assert.deepEqual(dlist('\\:: text'), ['term-is-backslash'])
      assert.deepEqual(dlist('a\\b text'), [undefined])
    })
  })

  describe('extractDocument', () => {
    const contexts = (lines) => extractDocument(lines).map(({ line, record }) => [line, record.context])

    it('skips the verbatim blocks, except for an escaped directive', () => {
      assert.deepEqual(contexts(['----', 'C:\\dir', '\\include::a.adoc[]', '----', 'C:\\dir']), [[3, 'verbatim'], [5, 'text']])
      assert.deepEqual(contexts(['```', 'C:\\dir', '```', '....', 'C:\\dir', '....', '++++', '\\alpha', '++++']), [])
      assert.deepEqual(contexts(['[source,java]', 'C:\\dir', 'C:\\dir', '', 'C:\\dir']), [[5, 'text']])
      assert.deepEqual(contexts(['[source]', '--', 'C:\\dir', '--', 'C:\\dir']), [[5, 'text']])
    })

    it('skips the comments', () => {
      assert.deepEqual(contexts(['// C:\\dir', '////', 'C:\\dir', '////']), [])
    })

    it('tells the contexts apart', () => {
      assert.deepEqual(contexts(['|===', '|a \\| b', '|===', 'a \\| b']), [[2, 'table'], [4, 'text']])
      assert.deepEqual(contexts([':name: C:\\dir', '[quote="a \\"b\\""]', 'image::C:\\dir\\a.png[]']), [[1, 'attribute-entry'], [2, 'block-attribute-line'], [2, 'block-attribute-line'], [3, 'block-macro-line'], [3, 'block-macro-line']])
      assert.deepEqual(contexts(['', ' \\* literal', ' C:\\dir', '', '* item', '  \\* text']), [[2, 'literal-paragraph'], [6, 'text']])
    })

    it('follows the value of an attribute entry that continues on the next lines', () => {
      const records = extractDocument([':name: one \\', '  two \\', '  C:\\dir', 'C:\\dir'])
      assert.deepEqual(records.map(({ line, record }) => [line, record.context, record.element]), [[1, 'attribute-entry', 'line-continuation'], [2, 'attribute-entry', 'line-continuation'], [3, 'attribute-entry', undefined], [4, 'text', undefined]])
    })
  })

  describe('classify', () => {
    it('names the first set that makes the character escapable', () => {
      assert.deepEqual(changes('a \\* b \\" c \\. d \\) e \\f \\1 \\ g \\é \\'), ['kept-before-original-set', 'kept-before-draft-set', 'kept-before-extended-set', 'kept-before-other-punctuation', 'kept-before-letter', 'kept-before-digit', 'kept-before-space', 'kept-before-non-ascii', 'kept-before-end-of-line'])
    })

    it('reports no change for an escape, a passthrough, and a line continuation', () => {
      assert.deepEqual(changes('\\*a* and +C:\\dir+'), ['none', 'none'])
      assert.deepEqual(changes(':name: one \\', 'attribute-entry'), ['none'])
    })

    it('reports the runs of backslashes', () => {
      assert.deepEqual(changes('\\\\server and \\\\**a**'), ['double-backslash', 'double-escape'])
    })

    it('only reads a UI macro as escaped when the repository sets the experimental attribute', () => {
      const [record] = analyzeLine('\\kbd:[Ctrl]')
      assert.equal(classify(record, { experimental: true }).today, 'removed')
      assert.equal(classify(record, { experimental: false }).today, 'kept')
      assert.equal(classify(record, { experimental: false }).change, 'kept-before-letter')
    })

    it('describes the kept backslashes only', () => {
      const [kept, removed] = analyzeLine('C:\\dir \\*a*').map((record) => classify(record))
      assert.deepEqual([kept.keptBefore, kept.shape, kept.element], ['letter', ['windows-drive-path'], undefined])
      assert.deepEqual([removed.keptBefore, removed.shape, removed.element], [undefined, undefined, 'constrained-formatting'])
    })

    it('reports a backslash in front of a block marker with what Asciidoctor does today', () => {
      assert.equal(classify(analyzeLine('\\* item')[0]).block, 'unordered-list-item/kept')
      assert.equal(classify(analyzeLine('\\include::a.adoc[]')[0]).block, 'directive/removed')
      assert.equal(classify(analyzeLine('\\word')[0]).block, undefined)
    })
  })

  it('shortens a long example around its first backslash', () => {
    assert.equal(formatExample('a \\* b'), 'a \\* b')
    const text = formatExample(`${'a'.repeat(200)} \\* ${'b'.repeat(200)}`)
    assert.ok(text.startsWith('…') && text.endsWith('…') && text.includes('\\*'))
  })

  it('runs on a document', () => {
    const result = runStudy(backslashEscapes, [fixtures])
    const rows = (key) => Object.fromEntries(result.dimensions.find((d) => d.key === key).rows.map((r) => [r.value, r.occurrences]))
    assert.deepEqual(rows('today'), { kept: 10, removed: 7 })
    assert.deepEqual(rows('context'), { text: 11, 'attribute-entry': 1, 'block-macro-line': 1, 'literal-paragraph': 1, passthrough: 1, table: 1, verbatim: 1 })
    assert.deepEqual(rows('element'), { directive: 2, 'constrained-formatting': 1, 'double-escape': 1, 'cell-separator': 1, 'ui-macro': 1, 'line-continuation': 1 })
    assert.deepEqual(rows('dlist'), { 'backslash-before-marker': 1 })
  })
})
