import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runStudy } from '../lib/census.js'
import attributeReferences, { classify, entryReader, extractDocument, scanInline, valueKinds } from '../lib/studies/attribute-references.js'

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'attribute-references')

// classifies the references of a document, with the attributes it defines
const impacts = (...lines) => extractDocument(lines).map(({ record }) => classify(record).impact)
const positions = (line) => scanInline(line).map((r) => r.position)

describe('attribute-references', () => {
  it('finds the position of a reference in the inline syntax', () => {
    assert.deepEqual(positions('See {url}[text] and {url}/path[text].'), ['reference-led-token', 'reference-led-token'])
    assert.deepEqual(positions('See link:{url}/{path}[the {name}].'), ['macro-target', 'macro-target', 'macro-attrlist'])
    assert.deepEqual(positions('See _link:{url}[text]_ and xref:{page}.adoc[].'), ['macro-target', 'macro-target'])
    assert.deepEqual(positions('See https://{host}/path and https://{host}[text].'), ['url-target', 'url-target'])
    assert.deepEqual(positions('See <<{id},{text}>> and [[{id}]].'), ['xref-target', 'xref-text', 'inline-anchor'])
    assert.deepEqual(positions('See {prefix}:{target}#id[text].'), ['macro-name', 'reference-led-token'])
    assert.deepEqual(positions('See link:{target} and {name}.'), ['macro-target-open', 'text'])
    assert.deepEqual(positions('A macro that continues link:{url}[on the'), ['macro-target'])
  })

  it('ignores an escaped reference and a reference in a passthrough', () => {
    assert.deepEqual(positions('\\{name} +{name}+ `+{name}+` ++{name}++ pass:[{name}] {name}'), ['text'])
  })

  it('skips the verbatim blocks, the comments and the attribute entries', () => {
    const records = extractDocument([':a: {b}', '// {a}', '----', '{a}', '----', '{a}', '////', '{a}', '////'])
    assert.deepEqual(records.map((r) => r.line), [6])
  })

  it('finds the position of a reference in the block syntax', () => {
    const p = (line) => extractDocument([line]).map(({ record }) => record.position)
    assert.deepEqual(p('[source,{lang}]'), ['block-attrlist'])
    assert.deepEqual(p('[[{id}]]'), ['block-anchor'])
    assert.deepEqual(p('image::{dir}/a.png[{alt}]'), ['block-macro-target', 'block-macro-attrlist'])
    assert.deepEqual(p('include::{dir}/a.adoc[]'), ['directive'])
    assert.deepEqual(p('ifeval::["{a}" == "b"]'), ['directive'])
    assert.deepEqual(p('[.{role}]#text#'), ['inline-anchor'])
  })

  it('reads an attribute entry that continues on the next line', () => {
    const entries = []
    const read = entryReader((name, value) => entries.push([name, value]))
    for (const line of [':A: one \\', '  two', ':b:', ':!c:', ':d!:', ':e: last']) read(line)
    assert.deepEqual(entries, [['a', 'one two'], ['b', ''], ['e', 'last']])
  })

  it('describes the value of an attribute', () => {
    const boundary = new Set(['starts-word', 'ends-open'])
    const k = (value) => [...valueKinds(value)].filter((kind) => !boundary.has(kind)).sort()
    assert.deepEqual([...valueKinds('Example (beta)')], ['starts-word', 'ends-open'])
    assert.deepEqual(k('*'), ['mark-only'])
    assert.deepEqual(k('a +b+ c'), ['passthrough'])
    assert.deepEqual(k('Example'), [])
    assert.deepEqual(k(''), ['empty'])
    assert.deepEqual(k('https://example.org'), ['url', 'url-start'])
    assert.deepEqual(k('https://example.org[Example]'), ['macro', 'url-start'])
    assert.deepEqual(k('see https://example.org now'), ['url-inside'])
    assert.deepEqual(k('xref:page.adoc'), ['macro-start'])
    assert.deepEqual(k('xref:page.adoc[Page]'), ['macro'])
    assert.deepEqual(k('<<id,Text>>'), ['comma', 'macro'])
    assert.deepEqual(k('https://example.org[Exa'), ['unbalanced', 'url-inside', 'url-start'])
    assert.deepEqual(k('pass:[<br>]'), ['pass'])
    assert.deepEqual(k('pass:q[*bold*]'), ['pass-subs'])
    assert.deepEqual(k('a *bold* word'), ['quotes'])
    assert.deepEqual(k('(C) Example'), ['replacement'])
    assert.deepEqual(k("the user's guide"), ['apostrophe'])
    assert.deepEqual(k('a&#8203;b'), ['character-reference'])
    assert.deepEqual(k('cols="1,2",opts=header'), ['comma', 'named-attribute'])
    assert.deepEqual(k('{base}/docs'), ['unresolved-reference', 'unresolved-start'])
  })

  it('reports the references whose value brings the syntax around them', () => {
    assert.deepEqual(impacts(':url: https://example.org', '{url}[text] and {url}/path[text]'), ['url-macro-from-value', 'url-macro-from-value'])
    assert.deepEqual(impacts(':base: https://example.org', ':url: {base}/docs', '{url}[text]'), ['url-macro-from-value'])
    assert.deepEqual(impacts(':page: xref:page.adoc', '{page}[text]'), ['macro-from-value'])
    assert.deepEqual(impacts('{prefix}:page.adoc[text]'), ['macro-name-from-value'])
    assert.deepEqual(impacts(':url: https://example.org', 'See {url}/path.'), ['bare-url-with-suffix'])
    assert.deepEqual(impacts(':attrs: cols="1,2",opts=header', '[{attrs}]'), ['attrlist-from-value'])
    assert.deepEqual(impacts(':attrs: role=external', 'link:https://example.org[text,{attrs}]'), ['attrlist-from-value'])
    assert.deepEqual(impacts(':alt: one, two', 'image:a.png[{alt}] link:a.html[{alt}]'), ['attrlist-from-value', 'in-macro'])
    assert.deepEqual(impacts(':target: https://example.org[text]', 'link:{target}'), ['attrlist-in-target-value'])
    assert.deepEqual(impacts(':half: https://example.org[Exa', '{half}mple]'), ['unbalanced-value'])
  })

  it('guesses from the form when the attribute is defined outside the documents', () => {
    assert.deepEqual(impacts('{docs}[text] and {docs}/path[text]'), ['url-macro-from-value-probable', 'url-macro-from-value-probable'])
    assert.deepEqual(impacts('See {url-docs} and {url-docs}/path and {product}.'), ['bare-url-value-probable', 'bare-url-with-suffix-probable', 'unknown-value'])
    assert.deepEqual(impacts(':url: {base}/docs', '{url}[text]'), ['url-macro-from-value-probable'])
    assert.deepEqual(impacts('${name} /api/{id} a{3} `{url}` x_{i}'), ['placeholder', 'placeholder', 'placeholder', 'placeholder', 'placeholder'])
  })

  it('reports the references whose value is a complete piece of inline syntax', () => {
    assert.deepEqual(impacts(':url: https://example.org', 'See {url}.'), ['bare-url-value'])
    assert.deepEqual(impacts(':gdk: https://example.org[GDK]', 'See the {gdk}.'), ['macro-in-value'])
    assert.deepEqual(impacts(':note: see https://example.org now', '{note}'), ['url-in-value'])
    assert.deepEqual(impacts(':list: dev@example.org', 'Write to {list}.'), ['email-in-value'])
    assert.deepEqual(impacts(':c: (C) Example', '{c}'), ['replacement-in-value'])
    assert.deepEqual(impacts(":t: the user's guide", '{t}'), ['apostrophe-in-value'])
    assert.deepEqual(impacts(':mu: &#956;', '10 {mu}s'), ['character-reference-in-value'])
    assert.deepEqual(impacts(':oc: pass:q[the `oc` tool]', '{oc}'), ['pass-with-subs-value'])
  })

  it('reports the references that give the same result', () => {
    assert.deepEqual(impacts(':product: Example', '{product} and {product}[1]'), ['plain-value', 'reference-led-plain'])
    assert.deepEqual(impacts(':url: https://example.org', 'link:{url}[text] https://example.org/{url} git@{url}'), ['in-macro', 'in-macro', 'url-not-linked'])
    assert.deepEqual(impacts(':br: pass:[<br>]', '{br}'), ['pass-value'])
    assert.deepEqual(impacts(':b: a *bold* word', '{b}'), ['formatting-marks-in-value'])
    assert.deepEqual(impacts('{nbsp} {docname} {plus}[x]'), ['character-attribute', 'intrinsic-attribute', 'character-attribute'])
    assert.deepEqual(impacts(':lang: ruby', '[source,{lang}]', 'image::{imagesdir}/a.png[]', 'include::{dir}/a.adoc[]'), ['in-block-metadata', 'in-block-metadata', 'directive'])
  })

  it('prefers the attributes defined in the document to the ones defined elsewhere in the repository', () => {
    const ctx = attributeReferences.createContext()
    attributeReferences.observe(':description: See https://example.org[Example]', ctx)
    const [{ record }] = extractDocument([':description: Plain text', '{description}'])
    assert.equal(classify(record, ctx).impact, 'plain-value')
    const [{ record: other }] = extractDocument(['{description}'])
    assert.equal(classify(other, ctx).impact, 'macro-in-value')
  })

  it('reports the references that the inline preprocessor of SDR-5 changes', () => {
    const sdr5 = (...lines) => extractDocument(lines).flatMap(({ record }) => classify(record).sdr5)
    assert.deepEqual(sdr5(':b: a *bold* word', '{b} and link:a.html[{b}]'), ['formatting-marks-in-value', 'formatting-marks-in-value'])
    assert.deepEqual(sdr5(':u: https://example.org/a__b__c', 'link:{u}[text]'), [])
    assert.deepEqual(sdr5(':p: Product', ':q: (beta)', '*bold*{p} **bold**{p} *bold*{q} *bold* {p}'), ['span-lost-after-reference'])
    assert.deepEqual(sdr5('*bold*{product} `{product}`'), ['span-lost-after-reference-probable'])
    assert.deepEqual(sdr5(':p: Product', ':q: (beta)', '{p}*bold* and {q}_it_ and {q}**bold**'), ['span-gained-before-reference'])
    assert.deepEqual(sdr5('{asterisk}a{asterisk} and 2{caret}8'), ['mark-attribute-twice', 'mark-attribute-twice', 'mark-attribute'])
    assert.deepEqual(sdr5(':star: *', '{star} one', '{plus} {pp} {nbsp}'), ['mark-attribute'])
    assert.deepEqual(sdr5('{startsb}a{endsb} {backslash}n'), ['bracket-attribute', 'bracket-attribute', 'backslash-attribute'])
    assert.deepEqual(sdr5('{empty}*not bold* {empty} a{empty}b'), ['empty-next-to-mark', 'empty-next-to-mark'])
    assert.deepEqual(sdr5(':c: a +b+ c', ':d: pass:[<b>]', '{c} {d}'), ['passthrough-in-value'])
  })

  it('gives a verdict for each case', () => {
    const verdict = (...lines) => classify(extractDocument(lines)[0].record).verdict
    assert.equal(verdict(':url: https://example.org', '{url}[text]'), 'breaks')
    assert.equal(verdict('{docs}[text]'), 'breaks-probably')
    assert.equal(verdict(':url: https://example.org', '{url}'), 'needs-value-parsing')
    assert.equal(verdict('{url-docs}'), 'needs-value-parsing-probably')
    assert.equal(verdict(':product: Example', '{product}'), 'same')
    assert.equal(verdict('{product}'), 'unknown')
    assert.equal(verdict('ifdef::a[{b}]'), 'out-of-scope')
  })

  it('runs against a directory', () => {
    const result = runStudy(attributeReferences, [fixtures])
    const count = (key) => Object.fromEntries(result.dimensions.find((d) => d.key === key).rows.map((r) => [r.value, r.occurrences]))
    assert.equal(result.totals.occurrences, 5)
    assert.deepEqual(count('impact'), {
      'url-macro-from-value': 1,
      'url-macro-from-value-probable': 1,
      'plain-value': 1,
      'bare-url-value': 1,
      'attrlist-from-value': 1,
    })
    assert.deepEqual(count('verdict'), { breaks: 2, 'breaks-probably': 1, same: 1, 'needs-value-parsing': 1 })
  })
})
