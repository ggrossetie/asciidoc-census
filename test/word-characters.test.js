import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runStudy } from '../lib/census.js'
import wordCharacters, {
  analyzeLine,
  attributeName,
  classify,
  compareSpans,
  describeMark,
  emDashes,
  extractDocument,
  formatExample,
  groupsOf,
  hasSpan,
  idsOf,
  sectionTitle,
  underscoreContexts,
} from '../lib/studies/word-characters.js'

const fixtures = fileURLToPath(new URL('fixtures/word-characters', import.meta.url))
// a Devanagari letter followed by a virama, and another letter
const KA_VIRAMA = 'क्'
const KHA = 'ख'
const ACUTE = '́'
const DEVANAGARI_ONE = '१'
const EMOJI = '✔️'

describe('word-characters', () => {
  describe('groups of characters', () => {
    it('finds the characters on which the definitions disagree', () => {
      assert.deepEqual(groupsOf(`e${ACUTE}`), ['mark'])
      assert.deepEqual(groupsOf(EMOJI), ['variation-selector'])
      assert.deepEqual(groupsOf(DEVANAGARI_ONE), ['decimal-digit'])
      assert.deepEqual(groupsOf('mc² and ½'), ['other-number'])
      assert.deepEqual(groupsOf('a‿b'), ['connector-punctuation'])
    })

    it('ignores the characters on which the definitions agree', () => {
      assert.deepEqual(groupsOf('snake_case 123'), [])
      // a precomposed letter, a roman numeral, and a vowel sign are alphabetic
      assert.deepEqual(groupsOf('café Ⅷ ि'), [])
    })

    it('describes a mark with its name and its script', () => {
      assert.equal(describeMark('U+0301'), 'combining acute accent (used with several scripts)')
      assert.equal(describeMark('U+094D'), 'Devanagari virama (Devanagari script)')
      assert.equal(describeMark('U+0E31'), 'Thai script')
    })
  })

  describe('spans', () => {
    it('finds a span that an underscore next to a formatting mark prevents', () => {
      assert.deepEqual(compareSpans('snake_*case*'), {
        definitions: ['alpha-d'],
        causes: ['underscore'],
        spans: ['strong'],
        effect: 'more-spans',
        underscore: ['identifier'],
      })
      assert.deepEqual(compareSpans('`foo`_bar').spans, ['monospace'])
      assert.deepEqual(compareSpans('[.x]#a#_').spans, ['mark'])
    })

    it('tells in which context the underscore is', () => {
      // Asciidoctor doesn't recognize the strong span of _*text*_, since an underscore precedes the asterisk
      assert.deepEqual(compareSpans('_*bold italic*_').underscore, ['nested-span'])
      assert.deepEqual(underscoreContexts('x _`a`_ y'), ['nested-span'])
      assert.deepEqual(underscoreContexts('parse_*, match_*'), ['identifier'])
      assert.deepEqual(underscoreContexts('PWM_`yy`_Duty'), ['identifier'])
      assert.deepEqual(underscoreContexts('a ____*b*'), ['underscore-run'])
      assert.deepEqual(underscoreContexts("'ini._L_.max'"), ['other'])
    })

    it('tells whether a line has a span', () => {
      assert.equal(hasSpan('a *b* c'), true)
      assert.equal(hasSpan('a __b__ c'), true)
      assert.equal(hasSpan('a * b'), false)
      assert.equal(hasSpan('snake_case'), false)
    })

    it('finds a span that a mark next to a formatting mark prevents', () => {
      for (const line of [`${KA_VIRAMA}*${KHA}*`, `*a*${ACUTE}`, `${EMOJI}*done*`]) {
        assert.deepEqual(compareSpans(line), { definitions: ['alpha-d', 'asciidoctor-js-4.4'], causes: ['mark'], spans: ['strong'], effect: 'more-spans' }, line)
      }
    })

    it('finds a span that a decimal digit of another script prevents', () => {
      assert.deepEqual(compareSpans(`${DEVANAGARI_ONE}*a*`), { definitions: ['alpha-d'], causes: ['decimal-digit'], spans: ['strong'], effect: 'more-spans' })
    })

    it('finds a span that an other number prevents in Asciidoctor.js only', () => {
      assert.deepEqual(compareSpans('²*a*'), { definitions: ['asciidoctor-js-4.4', 'asciidoctor-js-1970'], causes: [], spans: [], effect: undefined })
    })

    it('ignores the lines on which every definition gives the same result', () => {
      for (const line of ['a *b* c', '1*a*', 'foo_bar_baz', '*_bold italic_*', '_a_ _b_', 'é*a*']) {
        assert.equal(compareSpans(line), undefined, line)
      }
    })

    it('recognizes an unconstrained span before a constrained one', () => {
      // __init__ is an unconstrained emphasis for every definition
      assert.equal(compareSpans('__init__ and *x*'), undefined)
      assert.equal(compareSpans('the __x___ thing'), undefined)
    })
  })

  describe('attribute names', () => {
    it('classifies the name of an attribute entry', () => {
      assert.deepEqual(attributeName(':name: value'), ['ascii-word'])
      assert.deepEqual(attributeName(':!name:'), ['ascii-word'])
      assert.deepEqual(attributeName(':name!:'), ['ascii-word'])
      assert.deepEqual(attributeName(':café: value'), ['letter-not-ascii'])
      assert.deepEqual(attributeName(`:cafe${ACUTE}: value`), ['mark'])
      assert.deepEqual(attributeName(`:${DEVANAGARI_ONE}x: value`), ['decimal-digit'])
      assert.deepEqual(attributeName(':_x: value'), ['ascii-word', 'starts-with-underscore'])
      assert.deepEqual(attributeName(':2x: value'), ['ascii-word', 'starts-with-digit'])
      assert.deepEqual(attributeName(':a b.c: value'), ['removed-character'])
    })

    it('ignores the lines that are not attribute entries', () => {
      for (const line of ['text', ': x', '::', ':-name: value', 'term:: description', ':name:value']) {
        assert.equal(attributeName(line), undefined, line)
      }
    })
  })

  describe('ids', () => {
    it('classifies the ids of the anchors and of the attribute lists', () => {
      assert.deepEqual(idsOf('[[id]]'), ['ascii-word'])
      assert.deepEqual(idsOf('[[[bib]]]'), ['ascii-word'])
      assert.deepEqual(idsOf('anchor:café[]'), ['letter-not-ascii'])
      assert.deepEqual(idsOf('[#my-id.role]'), ['ascii-word'])
      assert.deepEqual(idsOf('[#x]#text#'), ['ascii-word'])
      assert.deepEqual(idsOf(`[[${KA_VIRAMA}${KHA}]]`), ['letter-not-ascii', 'mark'])
      assert.deepEqual(idsOf('[[1id]] [[b,Ref]]'), ['starts-with-digit', 'ascii-word'])
      assert.deepEqual(idsOf('[[{prefix}-id]]'), ['attribute-reference'])
      assert.deepEqual(idsOf('[[a b]]'), ['invalid-character'])
    })

    it('ignores what is not an id', () => {
      // a link text, and a test of a shell script
      assert.deepEqual(idsOf('see issue[#123] for details'), [])
      assert.deepEqual(idsOf('fixed in https://example.org/24[#24]'), [])
      assert.deepEqual(idsOf('latexmath:[[0.5, 2.0\\]]'), [])
      assert.deepEqual(idsOf('if [[ -f x ]]; then'), [])
      assert.deepEqual(idsOf('text'), [])
    })
  })

  describe('section titles', () => {
    it('classifies a section title from the id that is generated', () => {
      assert.deepEqual(sectionTitle('== Title'), ['ascii-only'])
      assert.deepEqual(sectionTitle('# Markdown'), ['ascii-only'])
      assert.deepEqual(sectionTitle('== Café'), ['letter-not-ascii'])
      assert.deepEqual(sectionTitle(`== ${KA_VIRAMA}${KHA}`), ['letter-not-ascii', 'mark', 'id-differs-asciidoctor-js-4.4'])
      assert.deepEqual(sectionTitle(`== ${EMOJI} Done`), ['variation-selector', 'id-differs-asciidoctor-js-4.4'])
      assert.deepEqual(sectionTitle('== E = mc²'), ['other-number', 'id-differs-asciidoctor-js-4.4', 'id-differs-asciidoctor-js-1970'])
      assert.deepEqual(sectionTitle(`=== a${DEVANAGARI_ONE}b ===`), ['decimal-digit'])
    })

    it('finds a mark that comes from the lowercase of a letter', () => {
      assert.deepEqual(sectionTitle('== Deep İstanbul'), ['mark', 'id-differs-asciidoctor-js-4.4'])
    })

    it('ignores the lines that are not section titles', () => {
      for (const line of ['text', '====', '==Title', '= ']) assert.equal(sectionTitle(line), undefined, line)
    })
  })

  describe('em dashes', () => {
    it('finds the two hyphens next to a character on which the definitions disagree', () => {
      assert.deepEqual(emDashes('a_--b'), ['underscore'])
      assert.deepEqual(emDashes('a--_b'), ['underscore'])
      assert.deepEqual(emDashes(`${KA_VIRAMA}--${KHA}`), ['mark'])
      assert.deepEqual(emDashes('x²--y'), ['other-number'])
      assert.deepEqual(emDashes(`a--${DEVANAGARI_ONE}`), ['decimal-digit'])
    })

    it('ignores the other hyphens', () => {
      for (const line of ['a--b', 'a -- b', '--_x', 'a_-b']) assert.deepEqual(emDashes(line), [], line)
    })

    it('ignores an underscore that is the mark of an emphasis', () => {
      assert.deepEqual(emDashes('[_-h_|_--help_]'), [])
      assert.deepEqual(emDashes('set to _--blank--_.'), [])
    })
  })

  describe('lines and documents', () => {
    it('reports every facet of a line', () => {
      assert.deepEqual(analyzeLine(`${KA_VIRAMA}*${KHA}* and e${ACUTE}`), {
        characters: ['mark'],
        marks: ['U+094D', 'U+0301'],
        spans: { definitions: ['alpha-d', 'asciidoctor-js-4.4'], causes: ['mark'], spans: ['strong'], effect: 'more-spans' },
      })
      assert.deepEqual(analyzeLine('[[1st]]'), { ids: ['starts-with-digit'] })
      assert.deepEqual(analyzeLine('a *b* c'), { span: 'with-span' })
      assert.equal(analyzeLine('a b c'), undefined)
      assert.equal(analyzeLine(''), undefined)
    })

    it('does not look for spans in a line that is not text', () => {
      assert.deepEqual(analyzeLine(':name: _*a*'), { name: ['ascii-word'] })
      assert.equal(analyzeLine('// _*a*'), undefined)
      assert.equal(analyzeLine('[quote, _*a*]'), undefined)
      assert.equal(analyzeLine('image::a_*b*.png[]'), undefined)
      // the delimiter of a quote block
      assert.equal(analyzeLine('____'), undefined)
    })

    it('skips the verbatim blocks and the comment blocks', () => {
      const lines = ['_*a*', '----', '_*b*', '----', '....', '_*c*', '....', '////', '_*d*', '////', '```js', '_*e*', '```', '_*f*']
      assert.deepEqual(extractDocument(lines).map((r) => r.line), [1, 14])
    })

    it('skips a binary file', () => {
      assert.deepEqual(extractDocument(['PK\0\0', '_*a*']), [{ line: 1, record: { document: 'binary' } }])
    })

    it('maps a record to the dimensions', () => {
      assert.deepEqual(classify(analyzeLine('_*a*')), {
        character: undefined,
        mark: undefined,
        definition: ['alpha-d'],
        cause: ['underscore'],
        'alpha-d-span': ['strong'],
        'alpha-d-effect': 'more-spans',
        'underscore-context': ['nested-span'],
        'span-line': undefined,
        'attribute-name': undefined,
        id: undefined,
        'section-title': undefined,
        'em-dash': undefined,
      })
      assert.deepEqual(classify({ document: 'binary' }), { document: 'binary' })
    })
  })

  describe('formatExample', () => {
    it('shortens a long line', () => {
      assert.equal(formatExample('x'.repeat(200)), `${'x'.repeat(160)}…`)
      assert.equal(formatExample('short'), 'short')
    })
  })

  it('aggregates a corpus', () => {
    const result = runStudy(wordCharacters, [fixtures])
    const rows = (key) => Object.fromEntries(result.dimensions.find((d) => d.key === key).rows.map((r) => [r.value, r.occurrences]))
    assert.deepEqual(rows('character'), { mark: 3, 'other-number': 1 })
    assert.deepEqual(rows('mark'), { 'U+094D': 2, 'U+0301': 1 })
    assert.deepEqual(rows('definition'), { 'alpha-d': 2, 'asciidoctor-js-4.4': 1 })
    assert.deepEqual(rows('cause'), { mark: 1, underscore: 1 })
    assert.deepEqual(rows('alpha-d-span'), { strong: 2 })
    assert.deepEqual(rows('alpha-d-effect'), { 'more-spans': 2 })
    assert.deepEqual(rows('underscore-context'), { identifier: 1 })
    assert.deepEqual(rows('span-line'), {})
    assert.deepEqual(rows('attribute-name'), { 'ascii-word': 1, mark: 1 })
    assert.deepEqual(rows('id'), { 'starts-with-digit': 1 })
    assert.deepEqual(rows('section-title'), {
      'ascii-only': 1,
      'letter-not-ascii': 1,
      mark: 1,
      'other-number': 1,
      'id-differs-asciidoctor-js-4.4': 2,
      'id-differs-asciidoctor-js-1970': 1,
    })
    assert.deepEqual(rows('em-dash'), { underscore: 1 })
    assert.deepEqual(rows('document'), { binary: 1 })
  })
})
