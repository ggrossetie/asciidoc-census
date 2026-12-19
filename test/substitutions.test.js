import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { classify, extractDocument, resolveSubs } from '../lib/studies/substitutions.js'

const classified = (...lines) => extractDocument(lines).map(({ record }) => classify(record))
const effects = (...lines) => classified(...lines).map((c) => c.effect)

describe('substitutions', () => {
  it('resolves the substitutions in the order they are applied', () => {
    assert.deepEqual(resolveSubs('q,c').subs, ['specialchars', 'quotes'])
    assert.deepEqual(resolveSubs('macros, attributes').subs, ['attributes', 'macros'])
    assert.deepEqual(resolveSubs('n').subs.length, 6)
    assert.deepEqual(resolveSubs('q,unknown'), { subs: ['quotes'], invalid: ['unknown'] })
    assert.deepEqual(resolveSubs('+quotes', ['specialchars', 'callouts']).subs, ['specialchars', 'quotes', 'callouts'])
    assert.deepEqual(resolveSubs('attributes+,-callouts', ['specialchars', 'callouts']).subs, ['specialchars', 'attributes'])
    assert.deepEqual(resolveSubs('attributes', ['specialchars', 'callouts']).subs, ['attributes'])
  })

  it('finds the pass macro in the text and around the value of an attribute entry', () => {
    const found = classified(':oc: pass:q[the `oc` tool]', 'A pass:[<b>] and pass:c,q[*b*] and \\pass:q[no].', '----', 'pass:q[listing]', '----', '// pass:q[comment]')
    assert.deepEqual(found.map((c) => c.usage), ['attribute-entry-pass', 'inline-pass', 'inline-pass'])
    assert.deepEqual(found.map((c) => c.effect), ['pass-quotes', 'pass-none', 'pass-quotes'])
    assert.equal(found[0]['attribute-entry-pass'], 'q')
    assert.equal(found[2]['inline-pass'], 'c,q')
  })

  it('tells what the pass macro asks for', () => {
    const e = (spec) => effects(`pass:${spec}[x]`)[0]
    assert.equal(e(''), 'pass-none')
    assert.equal(e('c'), 'pass-specialchars')
    assert.equal(e('a'), 'pass-attributes')
    assert.equal(e('c,a'), 'pass-attributes-specialchars')
    assert.equal(e('q'), 'pass-quotes')
    assert.equal(e('c,q,a'), 'pass-quotes')
    assert.equal(e('m'), 'pass-macros')
    assert.equal(e('n'), 'pass-normal')
    assert.equal(e('r'), 'pass-other')
    assert.equal(e('x'), 'pass-invalid')
  })

  it('tells what the subs attribute asks for, from the kind of block', () => {
    assert.deepEqual(effects('[source,java,subs="attributes+"]', '----', 'x', '----'), ['verbatim-attributes'])
    assert.deepEqual(effects('[subs=attributes]', '....', 'x', '....'), ['verbatim-attributes'])
    assert.deepEqual(effects('[subs="+quotes,+attributes"]', '----'), ['verbatim-quotes'])
    assert.deepEqual(effects('[listing,subs="+macros"]', 'x'), ['verbatim-macros'])
    assert.deepEqual(effects('[source,subs="normal"]', '----'), ['verbatim-normal'])
    assert.deepEqual(effects('[source,subs="none"]', '----'), ['verbatim-none'])
    assert.deepEqual(effects('[source,subs="verbatim"]', '----'), ['verbatim-default'])
    assert.deepEqual(effects('[source,subs="-callouts"]', '----'), ['verbatim-other'])
    assert.deepEqual(effects('[subs="quotes"]', '.Title', 'A paragraph.'), ['regular-reduced'])
    assert.deepEqual(effects('[subs="+attributes"]', 'A paragraph.'), ['regular-normal'])
    assert.deepEqual(effects('[subs="attributes"]', '++++', 'x', '++++'), ['pass-block'])
    assert.deepEqual(effects('[subs="attributes"]', ''), ['unknown-block'])
    assert.deepEqual(effects('[source,subs="{subs}"]', '----'), ['block-invalid'])
    assert.deepEqual(effects('[source,subs="foo"]', '----'), ['block-invalid'])
  })

  it('reports the value of the subs attribute and the kind of block', () => {
    const [c] = classified('[source, xml, subs="Verbatim, Attributes"]', '----')
    assert.equal(c['block-subs'], 'verbatim,attributes')
    assert.equal(c.context, 'listing')
  })
})
