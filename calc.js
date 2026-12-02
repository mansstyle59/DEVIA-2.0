/*
  DEVIA 2.0 — calculs de devis.
  Fonctions pures, sans dépendance. Tous les montants sont calculés en centimes
  pour éviter les erreurs d'arrondi. Utilisable dans le navigateur (window.DeviaCalc)
  et dans les tests Node (require).
*/
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DeviaCalc = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // Taux de TVA proposés. « na » = TVA non applicable (régime non assujetti ou ligne exonérée).
  const VAT_RATES = [20, 10, 5.5, 0];
  const NA = 'na';
  const UNITS = ['unité', 'm²', 'm', 'ml', 'heure', 'jour', 'forfait', 'kg', 'lot'];
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const euroFormatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

  // Convertit une saisie (« 12,5 » ou « 12.5 ») en nombre. Renvoie NaN si vide ou invalide.
  function toNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    if (typeof value !== 'string') return NaN;
    const s = value.trim().replace(',', '.');
    if (s === '') return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  // Comme toNumber, mais 0 à la place de NaN (pour les calculs après validation).
  function safeNumber(value) {
    const n = toNumber(value);
    return Number.isFinite(n) ? n : 0;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function toCents(euros) {
    return Math.round(euros * 100);
  }

  function parseVat(value) {
    if (value === NA) return NA;
    const n = Number(value);
    return VAT_RATES.includes(n) ? n : NA;
  }

  function formatEuro(cents) {
    return euroFormatter.format(cents / 100);
  }

  function computeLine(line, vatEnabled) {
    const qty = Math.max(0, safeNumber(line.qty));
    const priceCents = Math.max(0, toCents(safeNumber(line.price)));
    const discount = clamp(safeNumber(line.discount), 0, 100);
    const grossCents = Math.round(qty * priceCents);
    const discountCents = Math.round((grossCents * discount) / 100);
    const htCents = grossCents - discountCents;
    const vat = vatEnabled === false ? NA : parseVat(line.vat);
    return { grossCents, discountCents, htCents, vat };
  }

  function computeDeposit(deposit, ttcCents) {
    if (!deposit) return 0;
    const value = Math.max(0, safeNumber(deposit.value));
    if (deposit.type === 'amount') return Math.min(toCents(value), ttcCents);
    return Math.min(Math.round((ttcCents * clamp(value, 0, 100)) / 100), ttcCents);
  }

  function computeQuote({ lines = [], vatEnabled = true, deposit = null } = {}) {
    const computed = lines.map((line) => computeLine(line, vatEnabled));
    const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);

    const grossCents = sum(computed, (c) => c.grossCents);
    const discountCents = sum(computed, (c) => c.discountCents);
    const htCents = sum(computed, (c) => c.htCents);

    const rates = [...new Set(computed.map((c) => c.vat).filter((v) => v !== NA))].sort((a, b) => b - a);
    const vatBreakdown = rates.map((rate) => {
      const baseCents = sum(
        computed.filter((c) => c.vat === rate),
        (c) => c.htCents
      );
      return { rate, baseCents, taxCents: Math.round((baseCents * rate) / 100) };
    });

    const vatCents = sum(vatBreakdown, (b) => b.taxCents);
    const ttcCents = htCents + vatCents;
    const depositCents = computeDeposit(deposit, ttcCents);

    return {
      lines: computed,
      grossCents,
      discountCents,
      htCents,
      vatBreakdown,
      vatCents,
      ttcCents,
      depositCents,
      balanceCents: ttcCents - depositCents,
    };
  }

  // Renvoie la liste des erreurs à corriger avant enregistrement (liste vide = valide).
  function validateQuote(data, vatEnabled = true) {
    const errors = [];
    if (!data.client || !data.client.name || !data.client.name.trim()) {
      errors.push('Indiquez le nom du client.');
    }
    if (data.client && data.client.email && !EMAIL.test(data.client.email.trim())) {
      errors.push("L'adresse email du client semble invalide.");
    }
    if (!data.project || !data.project.title || !data.project.title.trim()) {
      errors.push("Indiquez l'objet du devis.");
    }
    if (data.validityDays !== '' && data.validityDays != null) {
      const days = toNumber(data.validityDays);
      if (!Number.isInteger(days) || days < 1) errors.push('La validité doit être un nombre entier de jours.');
    }
    if (data.deposit && data.deposit.value !== '' && data.deposit.value != null) {
      const value = toNumber(data.deposit.value);
      if (!Number.isFinite(value) || value < 0) {
        errors.push("Le montant de l'acompte doit être positif.");
      } else if (data.deposit.type !== 'amount' && value > 100) {
        errors.push("L'acompte ne peut pas dépasser 100 %.");
      }
    }
    const lines = data.lines || [];
    if (!lines.length) errors.push('Ajoutez au moins une prestation.');
    lines.forEach((line, index) => {
      const n = index + 1;
      if (!line.designation || !line.designation.trim()) {
        errors.push(`Prestation ${n} : désignation manquante.`);
      }
      const qty = toNumber(line.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        errors.push(`Prestation ${n} : la quantité doit être supérieure à 0.`);
      }
      const price = toNumber(line.price);
      if (!Number.isFinite(price) || price < 0) {
        errors.push(`Prestation ${n} : prix unitaire HT invalide.`);
      }
      const discount = line.discount === '' || line.discount == null ? 0 : toNumber(line.discount);
      if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
        errors.push(`Prestation ${n} : la remise doit être comprise entre 0 et 100 %.`);
      }
      if (vatEnabled && line.vat !== NA && !VAT_RATES.includes(Number(line.vat))) {
        errors.push(`Prestation ${n} : taux de TVA inconnu.`);
      }
    });
    return errors;
  }

  function quoteNumber(year, sequence) {
    return `DEV-${year}-${String(sequence).padStart(4, '0')}`;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  // Ajoute des jours à une date ISO (AAAA-MM-JJ) sans décalage de fuseau.
  function addDays(isoDate, days) {
    const [y, m, d] = String(isoDate).split('-').map(Number);
    const t = new Date(y, m - 1, d + Number(days || 0));
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  }

  function isExpired(validUntilIso, todayIso) {
    return Boolean(validUntilIso) && validUntilIso < todayIso;
  }

  return {
    VAT_RATES,
    NA,
    UNITS,
    toNumber,
    computeLine,
    computeQuote,
    computeDeposit,
    validateQuote,
    formatEuro,
    quoteNumber,
    addDays,
    isExpired,
  };
});
