import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runStudy } from '../lib/census.js'
import gapCharacters, { analyzeLine, classify, differingSpans, extractDocument, formatExample } from '../lib/studies/gap-characters.js'

const fixtures = fileURLToPath(new URL('fixtures/gap-characters', import.meta.url))
const NBSP = ' '
const NNBSP = ' '
const of = (text, key) => analyzeLine(text)?.[key] ?? []

describe('gap-characters', () => {
  describe('characters', () => {
    it('reports the Unicode spaces and the control characters of a line once', () => {
      assert.deepEqual(of(`a${NBSP}b${NBSP}c d`, 'characters'), ['U+00A0', 'U+2009'])
      assert.deepEqual(of('a​b\fc\vd\u0085e', 'characters'), ['U+200B', 'U+000C', 'U+000B', 'U+0085'])
    })

    it('ignores the lines that only contain spaces and regular characters', () => {
      assert.equal(analyzeLine('a *b* c'), undefined)
      assert.equal(analyzeLine(''), undefined)
      assert.equal(analyzeLine('[role="a b"]'), undefined)
    })
  })

  describe('spans', () => {
    it('finds the spans that the two definitions of \\s recognize differently', () => {
      assert.deepEqual(differingSpans(`a *${NBSP}bold* b`), ['strong'])
      assert.deepEqual(differingSpans(`*Note${NNBSP}*`), ['strong'])
      assert.deepEqual(differingSpans(`a _　x_ b`), ['emphasis'])
      assert.deepEqual(differingSpans(`a \`${NBSP}x\` b`), ['monospace'])
      assert.deepEqual(differingSpans(`a #${NBSP}x# b`), ['mark'])
      assert.deepEqual(differingSpans(`"\`${NBSP}x${NBSP}\`"`), ['double-quote'])
      assert.deepEqual(differingSpans(`'\`${NBSP}x${NBSP}\`'`), ['single-quote'])
      assert.deepEqual(differingSpans(`Test~a1${NBSP}a2~`), ['subscript'])
      assert.deepEqual(differingSpans('E^a b^'), ['superscript'])
    })

    it('ignores the spans that both definitions recognize, or that neither does', () => {
      assert.deepEqual(differingSpans(`«${NBSP}*mot*${NBSP}»`), [])
      assert.deepEqual(differingSpans(`a *b${NBSP}c* d`), [])
      assert.deepEqual(differingSpans('a *\tbold* b'), [])
      assert.deepEqual(differingSpans('Test~a1 a2~'), [])
      // a zero width space isn't matched by \s in Ruby nor in JavaScript
      assert.deepEqual(differingSpans('a *​bold* b'), [])
    })

    it('reports them as a Unicode space that touches the syntax', () => {
      assert.deepEqual(of(`a *${NBSP}bold* b`, 'unicode'), ['span-differs'])
      assert.deepEqual(of(`a *${NBSP}bold* b`, 'spans'), ['strong'])
    })
  })

  describe('Unicode spaces', () => {
    it('finds a line made only of Unicode spaces', () => {
      assert.deepEqual(of(NBSP, 'unicode'), ['only-unicode-spaces'])
      assert.deepEqual(of(` ${NBSP}\t　`, 'unicode'), ['only-unicode-spaces'])
      assert.deepEqual(of(' \t', 'unicode'), [])
    })

    it('finds a Unicode space at the start or at the end of a line', () => {
      assert.deepEqual(of(`text${NBSP}`, 'unicode'), ['trailing'])
      assert.deepEqual(of(`text${NBSP} \t`, 'unicode'), ['trailing'])
      assert.deepEqual(of(`${NBSP}text`, 'unicode'), ['leading'])
      assert.deepEqual(of(`a${NBSP}b`, 'unicode'), [])
    })

    it('finds a Unicode space after a block marker', () => {
      for (const line of [`*${NBSP}item`, `  -${NBSP}item`, `1.${NBSP}item`, `==${NBSP}Title`, `:name:${NBSP}value`, `NOTE:${NBSP}text`, `term::${NBSP}desc`]) {
        assert.deepEqual(of(line, 'unicode'), ['after-block-marker'], line)
      }
      assert.deepEqual(of(`* item${NBSP}one`, 'unicode'), [])
      // a block delimiter or a thematic break isn't a list marker
      assert.deepEqual(of(`***${NBSP}`, 'unicode'), ['trailing'])
    })

    it('finds a Unicode space inside a bare URL or a macro target', () => {
      assert.deepEqual(of(`see https://example.org/a${NBSP}b end`, 'unicode'), ['inside-bare-url'])
      assert.deepEqual(of(`see${NBSP}https://example.org end`, 'unicode'), [])
      assert.deepEqual(of(`link:a${NBSP}b.html[text]`, 'unicode'), ['macro-target'])
      assert.deepEqual(of(`image::a.png${NBSP}[]`, 'unicode'), ['macro-target'])
    })

    it('finds a Unicode space in a block attribute line or at the edge of a table cell', () => {
      assert.deepEqual(of(`[quote,${NBSP}Author]`, 'unicode'), ['block-attribute-line'])
      assert.deepEqual(of(`|${NBSP}|b`, 'unicode'), ['table-cell-edge'])
      assert.deepEqual(of(`|a${NBSP}|b`, 'unicode'), ['table-cell-edge'])
      assert.deepEqual(of(`|a${NBSP}b |c`, 'unicode'), [])
    })
  })

  describe('tabs', () => {
    it('classifies where a tab is used', () => {
      assert.deepEqual(of('\tindented', 'tab'), ['indented-line'])
      assert.deepEqual(of('name:\tvalue', 'tab'), ['inside-line'])
      assert.deepEqual(of('*\titem', 'tab'), ['inside-line', 'inside-formatting-mark', 'after-block-marker'])
      assert.deepEqual(of('==\tTitle', 'tab'), ['inside-line', 'after-block-marker'])
      assert.deepEqual(of('[source,\truby]', 'tab'), ['inside-line', 'block-attribute-line'])
      assert.deepEqual(of('one\t+', 'tab'), ['inside-line', 'before-hard-line-break-plus'])
      assert.deepEqual(of('text\t', 'tab'), [])
    })
  })

  describe('role values', () => {
    it('finds a tab or repeated spaces between two role names', () => {
      assert.deepEqual(of('[role="a\tb"]', 'role'), ['tab'])
      assert.deepEqual(of('[role="a  b"]', 'role'), ['repeated-spaces'])
      assert.deepEqual(of("[role='a   b']", 'role'), ['repeated-spaces'])
      assert.deepEqual(of('[role="a b",opts="x\ty"]', 'role'), [])
    })
  })

  describe('control characters', () => {
    it('classifies where a form feed or a vertical tab is used', () => {
      assert.deepEqual(of('\f', 'control'), ['form-feed', 'alone-on-line'])
      assert.deepEqual(of(' \v\t', 'control'), ['vertical-tab', 'alone-on-line'])
      assert.deepEqual(of('text\f', 'control'), ['form-feed', 'trailing'])
      assert.deepEqual(of('a\fb', 'control'), ['form-feed'])
      assert.deepEqual(of('|\fa |b', 'control'), ['form-feed', 'table-cell-edge'])
      assert.deepEqual(of('|a\f|b', 'control'), ['form-feed', 'table-cell-edge'])
    })

    it('finds a carriage return that is not part of a line ending', () => {
      assert.deepEqual(of('a\rb', 'control'), ['carriage-return-inside-line'])
      assert.deepEqual(of('text\r', 'control'), ['carriage-return-before-line-ending'])
      assert.deepEqual(of('\r', 'control'), ['carriage-return-before-line-ending'])
    })
  })

  describe('extractDocument', () => {
    it('returns one record per line that has something to report', () => {
      const records = extractDocument(['a', `b${NBSP}`, '', '\tc'])
      assert.deepEqual(records.map((r) => r.line), [2, 4])
    })

    it('ignores a byte order mark at the start of the file only', () => {
      assert.deepEqual(extractDocument(['﻿= Title', 'text']), [])
      assert.deepEqual(extractDocument(['= Title', '﻿text'])[0].record.characters, ['U+FEFF'])
    })

    it('skips a file with a NUL character in its first 8000 characters', () => {
      assert.deepEqual(extractDocument(['PK', `\0${NBSP}`, NBSP]), [{ line: 2, record: { document: 'binary' } }])
      const text = [...Array(100).fill('x'.repeat(100)), `a\0b${NBSP}`]
      assert.deepEqual(extractDocument(text).map((r) => r.line), [101])
    })
  })

  describe('classify', () => {
    it('maps a record to the dimensions', () => {
      assert.deepEqual(classify(analyzeLine(`*${NBSP}a\tb`)), {
        character: ['U+00A0'],
        unicode: ['after-block-marker'],
        span: [],
        tab: ['inside-line'],
        role: [],
        control: [],
      })
      assert.deepEqual(classify({ document: 'binary' }), { document: 'binary' })
    })
  })

  describe('formatExample', () => {
    it('makes the tabs and the invisible characters visible', () => {
      assert.equal(formatExample(`a${NBSP}b\tc\fd\re​f\0`), 'a<00A0>b→c<000C>d<000D>e<200B>f<0000>')
    })

    it('shortens a long line', () => {
      assert.equal(formatExample('x'.repeat(200)), `${'x'.repeat(160)}…`)
    })
  })

  it('aggregates a corpus', () => {
    const result = runStudy(gapCharacters, [fixtures])
    const rows = (key) => Object.fromEntries(result.dimensions.find((d) => d.key === key).rows.map((r) => [r.value, r.occurrences]))
    assert.deepEqual(rows('character'), { 'U+00A0': 4, 'U+000C': 1 })
    assert.deepEqual(rows('unicode'), { 'span-differs': 1, 'only-unicode-spaces': 1, 'table-cell-edge': 1 })
    assert.deepEqual(rows('span'), { subscript: 1 })
    assert.deepEqual(rows('tab'), { 'inside-line': 1, 'inside-formatting-mark': 1, 'after-block-marker': 1 })
    assert.deepEqual(rows('control'), { 'form-feed': 1, 'alone-on-line': 1 })
    assert.deepEqual(rows('document'), { binary: 1 })
    const [example] = result.dimensions.find((d) => d.key === 'unicode').rows.find((r) => r.value === 'only-unicode-spaces').examples
    assert.equal(example.text, '<00A0>')
    assert.equal(example.line, 7)
  })
})
