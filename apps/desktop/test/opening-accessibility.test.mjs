import assert from 'node:assert/strict';
import test from 'node:test';
import {openingAccessibilityNotes} from '../public/gallery.js';

const mismatch={rule:'label-content-name-mismatch',impact:'serious',count:3};
test('explains only the given opening audit in ordinary language, showing severity and count',()=>{
 const rows=openingAccessibilityNotes('FAIL',undefined,[mismatch]);
 assert.equal(rows.length,1);
 assert.match(rows[0],/^Grave · 3 elementi · L’etichetta visibile/);
 assert.match(rows[0],/le parole mostrate sul controllo/);
 assert.doesNotMatch(rows[0],/label-content-name-mismatch|18 elementi/);
 assert.match(openingAccessibilityNotes('FAIL',null,[{rule:'heading-order',impact:'moderate',count:1}])[0],/^Moderata · 1 elemento · Regola heading-order/);
});
test('does not present an opening finding on a checkpoint or under another verdict',()=>{
 for(const status of ['PASS','OPEN','ERROR',undefined])assert.equal(openingAccessibilityNotes(status,undefined,[mismatch]),null);
 assert.equal(openingAccessibilityNotes('FAIL',1,[mismatch]),null);
});
test('absence is not an all-clear; an observed empty list stays local and leaves the verdict alone',()=>{
 for(const missing of [undefined,null,{},[mismatch,mismatch],[{...mismatch,rule:'<html>'}],[{...mismatch,count:0}],[{...mismatch,impact:'high'}],Array(33).fill(mismatch)])
  assert.match(openingAccessibilityNotes('FAIL',null,missing)[0],/non disponibile/);
 assert.match(openingAccessibilityNotes('FAIL',null,[])[0],/verdetto della versione non cambia/);
});
