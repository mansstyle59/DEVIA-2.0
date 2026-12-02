'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../calc.js');

const line = (overrides = {}) => ({
  designation: 'Pose carrelage',
  description: '',
  unit: 'm²',
  qty: '1',
  price: '0',
  discount: '0',
  vat: '20',
  ...overrides,
});

test('toNumber accepte la virgule française et rejette les saisies vides', () => {
  assert.equal(calc.toNumber('12,5'), 12.5);
  assert.equal(calc.toNumber('12.5'), 12.5);
  assert.ok(Number.isNaN(calc.toNumber('')));
  assert.ok(Number.isNaN(calc.toNumber('abc')));
});

test('une ligne calcule quantité x prix puis applique la remise', () => {
  const c = calc.computeLine(line({ qty: '2', price: '10,5', discount: '10' }), true);
  assert.equal(c.grossCents, 2100);
  assert.equal(c.discountCents, 210);
  assert.equal(c.htCents, 1890);
  assert.equal(c.vat, 20);
});

test('quantité négative et remise hors bornes sont ramenées à des valeurs sûres', () => {
  const c = calc.computeLine(line({ qty: '-3', price: '50', discount: '150' }), true);
  assert.equal(c.grossCents, 0);
  assert.equal(c.htCents, 0);
  const d = calc.computeLine(line({ qty: '1', price: '100', discount: '150' }), true);
  assert.equal(d.discountCents, 10000);
  assert.equal(d.htCents, 0);
});

test('les totaux sont regroupés par taux de TVA', () => {
  const q = calc.computeQuote({
    lines: [
      line({ qty: '1', price: '1000', vat: '20' }),
      line({ qty: '1', price: '500', vat: '20' }),
      line({ qty: '1', price: '200', vat: '5.5' }),
    ],
  });
  assert.equal(q.htCents, 170000);
  assert.deepEqual(
    q.vatBreakdown.map((b) => [b.rate, b.baseCents, b.taxCents]),
    [
      [20, 150000, 30000],
      [5.5, 20000, 1100],
    ]
  );
  assert.equal(q.vatCents, 31100);
  assert.equal(q.ttcCents, 201100);
});

test('une ligne en TVA non applicable ne compte aucune TVA', () => {
  const q = calc.computeQuote({
    lines: [line({ qty: '1', price: '100', vat: 'na' })],
  });
  assert.equal(q.vatCents, 0);
  assert.equal(q.ttcCents, 10000);
  assert.deepEqual(q.vatBreakdown, []);
});

test('un régime non assujetti force la TVA à non applicable sur toutes les lignes', () => {
  const q = calc.computeQuote({
    vatEnabled: false,
    lines: [line({ qty: '1', price: '100', vat: '20' })],
  });
  assert.equal(q.vatCents, 0);
  assert.equal(q.ttcCents, 10000);
});

test('un acompte en pourcentage est calculé sur le TTC et le solde suit', () => {
  const q = calc.computeQuote({
    lines: [line({ qty: '1', price: '1000', vat: '20' })],
    deposit: { type: 'percent', value: '30' },
  });
  assert.equal(q.ttcCents, 120000);
  assert.equal(q.depositCents, 36000);
  assert.equal(q.balanceCents, 84000);
});

test('un acompte en euros ne dépasse jamais le TTC', () => {
  const q = calc.computeQuote({
    lines: [line({ qty: '1', price: '100', vat: '0' })],
    deposit: { type: 'amount', value: '500' },
  });
  assert.equal(q.depositCents, 10000);
  assert.equal(q.balanceCents, 0);
});

test('la validation signale les erreurs bloquantes', () => {
  const errors = calc.validateQuote(
    {
      client: { name: '', email: 'pas-un-email' },
      project: { title: '' },
      validityDays: '0',
      deposit: { type: 'percent', value: '120' },
      lines: [
        { designation: '', qty: '-1', price: '10', discount: '0', vat: '20' },
        { designation: 'Peinture', qty: '2', price: '', discount: '0', vat: '42' },
      ],
    },
    true
  );
  const text = errors.join('\n');
  assert.match(text, /nom du client/);
  assert.match(text, /email/);
  assert.match(text, /objet/);
  assert.match(text, /validité/);
  assert.match(text, /100 %/);
  assert.match(text, /Prestation 1 : désignation manquante/);
  assert.match(text, /Prestation 1 : la quantité/);
  assert.match(text, /Prestation 2 : prix unitaire HT invalide/);
  assert.match(text, /Prestation 2 : taux de TVA inconnu/);
});

test('un devis complet et correct ne produit aucune erreur', () => {
  const errors = calc.validateQuote(
    {
      client: { name: 'Marie Dupont', email: 'marie@exemple.fr' },
      project: { title: 'Salle de bains' },
      validityDays: '30',
      deposit: { type: 'percent', value: '' },
      lines: [line({ designation: 'Carrelage', qty: '20', price: '45', vat: '10' })],
    },
    true
  );
  assert.deepEqual(errors, []);
});

test('le numéro de devis est formaté avec une séquence sur quatre chiffres', () => {
  assert.equal(calc.quoteNumber(2026, 7), 'DEV-2026-0007');
});

test('addDays ajoute la validité sans décalage de fuseau', () => {
  assert.equal(calc.addDays('2026-12-02', 30), '2027-01-01');
  assert.equal(calc.addDays('2026-02-27', 2), '2026-03-01');
});

test('isExpired compare la date de fin de validité au jour donné', () => {
  assert.equal(calc.isExpired('2026-12-01', '2026-12-02'), true);
  assert.equal(calc.isExpired('2026-12-02', '2026-12-02'), false);
});
