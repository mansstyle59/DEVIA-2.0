'use strict';
/*
  DEVIA 2.0 — interface et stockage local (phase 1).
  Toutes les données saisies sont insérées avec textContent / Node : aucun HTML
  issu de l'utilisateur n'est interprété.
*/
(function () {
  const C = window.DeviaCalc;
  const KEYS = {
    quotes: 'devia2_quotes_v2',
    legacy: 'devia2_quotes_v1', // ancien prototype : lu une fois, jamais supprimé
    company: 'devia2_company_v1',
    seq: 'devia2_seq_v1',
  };
  const VIEWS = ['accueil', 'devis', 'mes-devis', 'entreprise'];
  const STATUS = {
    brouillon: 'En préparation',
    envoyé: 'Envoyé',
    accepté: 'Accepté',
    refusé: 'Refusé',
    archivé: 'Archivé',
  };
  const CLIENT_FIELDS = {
    clientName: 'name',
    clientCompany: 'company',
    clientAddress: 'address',
    clientZip: 'zip',
    clientCity: 'city',
    clientPhone: 'phone',
    clientEmail: 'email',
  };
  const COMPANY_FIELDS = {
    coName: 'name',
    coOwner: 'owner',
    coAddress: 'address',
    coZip: 'zip',
    coCity: 'city',
    coSiret: 'siret',
    coVat: 'vat',
    coPhone: 'phone',
    coEmail: 'email',
    coWeb: 'web',
    coBank: 'bank',
    coLegal: 'legal',
  };
  const VAT_OPTIONS = [
    ['20', '20 %'],
    ['10', '10 %'],
    ['5.5', '5,5 %'],
    ['0', '0 %'],
    ['na', 'Non applicable'],
  ];
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const $ = (id) => document.getElementById(id);
  const els = {
    form: $('quoteForm'),
    lines: $('lines'),
    totals: $('totals'),
    sheet: $('sheet'),
    preview: $('preview'),
    messages: $('formMessages'),
    toast: $('toast'),
    voiceBtn: $('voice'),
    voiceStatus: $('voiceStatus'),
    quoteState: $('quoteState'),
    quoteNumber: $('quoteNumber'),
    companyForm: $('companyForm'),
    companyMessages: $('companyMessages'),
    list: $('quoteList'),
    recent: $('recentList'),
  };

  let quotes = [];
  let company = {};
  let seq = {};
  let lines = [];
  let editingId = null;
  let listening = false;
  let toastTimer = null;

  /* ---------- utilitaires ---------- */

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value == null || value === false) return;
      if (key === 'class') el.className = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'value') el.value = value;
      else el.setAttribute(key, value === true ? '' : String(value));
    });
    children.flat().forEach((child) => {
      if (child == null || child === false) return;
      el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return el;
  }

  const pad = (n) => String(n).padStart(2, '0');
  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fmtDate = (iso) => {
    if (!iso) return '—';
    const [y, m, d] = String(iso).split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('fr-FR');
  };
  const fmtNum = (n) => Number(n || 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
  const formatRate = (rate) => `${String(rate).replace('.', ',')} %`;
  const currentVatEnabled = () => company.regime !== 'non-assujetti';
  const totalTtc = (q) =>
    C.computeQuote({ lines: q.lines || [], vatEnabled: q.vatEnabled !== false, deposit: q.deposit }).ttcCents;

  function showToast(message, isError) {
    els.toast.textContent = message;
    els.toast.className = 'toast' + (isError ? ' is-error' : '');
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 3200);
  }

  function showMessages(box, messages, isError) {
    if (!messages.length) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    box.hidden = false;
    box.className = 'messages' + (isError ? ' is-error' : '');
    box.replaceChildren(...messages.map((m) => h('p', {}, m)));
  }

  /* ---------- stockage ---------- */

  function readJSON(key, fallback) {
    let raw;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return { value: fallback, ok: false };
    }
    if (raw == null) return { value: fallback, ok: true };
    try {
      return { value: JSON.parse(raw), ok: true };
    } catch {
      // Donnée illisible : on la conserve sous une autre clé avant toute écriture.
      try {
        localStorage.setItem(`${key}_illisible_${Date.now()}`, raw);
      } catch {
        /* stockage saturé : rien de plus à faire */
      }
      return { value: fallback, ok: false };
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function migrateLegacy() {
    const legacy = readJSON(KEYS.legacy, []).value;
    if (!Array.isArray(legacy)) return [];
    const migrated = legacy.map((q) => ({
      id: newId(),
      legacy: true,
      number: '',
      status: 'brouillon',
      createdAt: q.date || new Date().toISOString(),
      updatedAt: q.date || new Date().toISOString(),
      date: String(q.date || '').slice(0, 10) || todayIso(),
      validityDays: 30,
      delivery: '',
      paymentTerms: '',
      conditions: '',
      deposit: { type: 'percent', value: 0 },
      client: { name: q.client || '', company: '', address: '', zip: '', city: '', phone: '', email: q.email || '' },
      project: { title: q.title || '', description: q.description || '' },
      lines: (q.lines || []).map((l) => ({
        designation: l.name || '',
        description: '',
        unit: 'unité',
        qty: String(l.qty ?? 1),
        price: String(l.price ?? 0),
        discount: '0',
        vat: String(q.rate ?? 20),
      })),
      vatEnabled: true,
    }));
    if (migrated.length) writeJSON(KEYS.quotes, migrated);
    return migrated;
  }

  function loadAll() {
    const q = readJSON(KEYS.quotes, null);
    if (!q.ok) showToast('Des données enregistrées étaient illisibles. Une copie a été conservée.', true);
    quotes = q.value === null ? migrateLegacy() : Array.isArray(q.value) ? q.value : [];
    company = readJSON(KEYS.company, {}).value || {};
    seq = readJSON(KEYS.seq, {}).value || {};
  }

  /* ---------- navigation ---------- */

  function show(view) {
    const target = VIEWS.includes(view) ? view : 'accueil';
    document.querySelectorAll('[data-view]').forEach((section) => {
      section.hidden = section.dataset.view !== target;
    });
    document.querySelectorAll('[data-nav]').forEach((link) => {
      if (link.dataset.nav === target) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (location.hash !== '#' + target) history.replaceState(null, '', '#' + target);
    if (target !== 'devis') closePreview();
    if (target === 'accueil') renderHome();
    if (target === 'mes-devis') renderList();
    if (target === 'entreprise') fillCompany();
    if (target === 'devis') refresh();
    window.scrollTo(0, 0);
  }

  /* ---------- lignes de prestation ---------- */

  function newLine() {
    return { designation: '', description: '', unit: 'unité', qty: '1', price: '', discount: '0', vat: '20' };
  }

  function fieldInput(label, line, key, attrs, wrapClass) {
    const input = h('input', Object.assign({ 'aria-label': label }, attrs));
    input.value = line[key];
    input.addEventListener('input', () => {
      line[key] = input.value;
    });
    return h('label', { class: wrapClass || '' }, h('span', {}, label), input);
  }

  function fieldSelect(label, line, key, options, disabled) {
    const select = h('select', { 'aria-label': label, disabled: disabled });
    options.forEach(([value, text]) => select.append(h('option', { value }, text)));
    select.value = line[key];
    select.addEventListener('change', () => {
      line[key] = select.value;
    });
    return h('label', {}, h('span', {}, label), select);
  }

  function renderLines() {
    const vatEnabled = currentVatEnabled();
    const cards = lines.map((line, index) =>
      h(
        'article',
        { class: 'line-card' },
        h(
          'div',
          { class: 'line-head' },
          h('b', {}, `Prestation ${index + 1}`),
          h(
            'button',
            {
              class: 'remove',
              type: 'button',
              'aria-label': `Supprimer la prestation ${index + 1}`,
              onclick: () => removeLine(index),
            },
            '×'
          )
        ),
        fieldInput('Désignation', line, 'designation', { placeholder: 'Ex. : Pose carrelage', maxlength: '120' }, 'wide'),
        fieldInput('Détail (facultatif)', line, 'description', { placeholder: 'Matériaux, finitions…', maxlength: '300' }, 'wide'),
        h(
          'div',
          { class: 'line-grid' },
          fieldInput('Quantité', line, 'qty', { type: 'number', inputmode: 'decimal', min: '0', step: 'any' }),
          fieldSelect('Unité', line, 'unit', C.UNITS.map((u) => [u, u])),
          fieldInput('Prix unitaire HT (€)', line, 'price', { type: 'number', inputmode: 'decimal', min: '0', step: '0.01' }),
          fieldInput('Remise (%)', line, 'discount', { type: 'number', inputmode: 'decimal', min: '0', max: '100', step: '0.01' }),
          fieldSelect('TVA', line, 'vat', VAT_OPTIONS, !vatEnabled)
        ),
        h('p', { class: 'line-total' }, 'Total HT : ', h('b', { class: 'line-total-value' }, '0,00 €'))
      )
    );
    els.lines.replaceChildren(...cards);
    refresh();
  }

  function addLine() {
    lines.push(newLine());
    renderLines();
    const last = els.lines.lastElementChild;
    if (last) last.querySelector('input').focus();
  }

  function removeLine(index) {
    lines.splice(index, 1);
    renderLines();
  }

  /* ---------- formulaire ---------- */

  function readForm() {
    const f = els.form.elements;
    const client = {};
    Object.entries(CLIENT_FIELDS).forEach(([name, key]) => {
      client[key] = f[name].value.trim();
    });
    return {
      client,
      project: { title: f.title.value.trim(), description: f.description.value.trim() },
      date: f.date.value,
      validityDays: f.validityDays.value.trim(),
      delivery: f.delivery.value.trim(),
      paymentTerms: f.paymentTerms.value.trim(),
      conditions: f.conditions.value.trim(),
      deposit: { type: f.depositType.value, value: f.depositValue.value.trim() },
      lines: lines.map((l) => ({ ...l, designation: l.designation.trim(), description: l.description.trim() })),
    };
  }

  function fillForm(q) {
    const f = els.form.elements;
    Object.entries(CLIENT_FIELDS).forEach(([name, key]) => {
      f[name].value = (q.client && q.client[key]) || '';
    });
    f.title.value = (q.project && q.project.title) || '';
    f.description.value = (q.project && q.project.description) || '';
    f.date.value = q.date || todayIso();
    f.validityDays.value = q.validityDays ?? 30;
    f.delivery.value = q.delivery || '';
    f.paymentTerms.value = q.paymentTerms || '';
    f.conditions.value = q.conditions || '';
    f.depositType.value = (q.deposit && q.deposit.type) || 'percent';
    f.depositValue.value = (q.deposit && q.deposit.value) || '';
    lines =
      q.lines && q.lines.length
        ? q.lines.map((l) => ({
            designation: l.designation || '',
            description: l.description || '',
            unit: l.unit || 'unité',
            qty: String(l.qty ?? '1'),
            price: String(l.price ?? ''),
            discount: String(l.discount ?? '0'),
            vat: String(l.vat ?? '20'),
          }))
        : [newLine()];
    renderLines();
  }

  function currentQuote() {
    return quotes.find((q) => q.id === editingId) || null;
  }

  function numberLabel(q) {
    if (!q) return 'Brouillon';
    if (q.number) return q.number;
    return q.legacy ? 'Ancien devis' : 'Brouillon';
  }

  function setHeader(q) {
    els.quoteState.textContent = q ? `DEVIS · ${STATUS[q.status] || ''}`.toUpperCase() : 'NOUVEAU DEVIS';
    els.quoteNumber.textContent = numberLabel(q);
  }

  function startNewQuote() {
    editingId = null;
    fillForm({ date: todayIso(), validityDays: 30, deposit: { type: 'percent', value: '' } });
    setHeader(null);
    showMessages(els.messages, []);
  }

  function openQuote(id) {
    const q = quotes.find((x) => x.id === id);
    if (!q) return;
    editingId = id;
    fillForm(q);
    setHeader(q);
    showMessages(els.messages, []);
    location.hash = '#devis';
    show('devis');
  }

  function duplicateQuote(id) {
    const q = quotes.find((x) => x.id === id);
    if (!q) return;
    const copy = JSON.parse(JSON.stringify(q));
    editingId = null;
    fillForm({ ...copy, date: todayIso(), validityDays: copy.validityDays ?? 30 });
    setHeader(null);
    showMessages(els.messages, []);
    show('devis');
    showToast('Copie créée : modifiez-la puis enregistrez.');
  }

  function onSave(event) {
    event.preventDefault();
    const data = readForm();
    const vatEnabled = currentVatEnabled();
    const errors = C.validateQuote(data, vatEnabled);
    if (errors.length) {
      showMessages(els.messages, errors, true);
      els.messages.scrollIntoView({ block: 'center' });
      return;
    }
    showMessages(els.messages, []);

    const prevQuotes = quotes.slice();
    const prevSeq = { ...seq };
    const prevEditing = editingId;
    const now = new Date().toISOString();
    let q = currentQuote();
    if (!q) {
      q = { id: newId(), status: 'brouillon', createdAt: now };
      quotes.unshift(q);
      editingId = q.id;
    }
    const rollback = () => {
      quotes = prevQuotes;
      seq = prevSeq;
      editingId = prevEditing;
      showToast('Stockage saturé : devis non enregistré. Exportez vos données.', true);
    };
    Object.assign(q, {
      client: data.client,
      project: data.project,
      date: data.date || todayIso(),
      validityDays: data.validityDays === '' ? 30 : C.toNumber(data.validityDays),
      delivery: data.delivery,
      paymentTerms: data.paymentTerms,
      conditions: data.conditions,
      deposit: { type: data.deposit.type, value: data.deposit.value === '' ? 0 : C.toNumber(data.deposit.value) },
      lines: data.lines,
      vatEnabled,
      updatedAt: now,
    });
    if (!q.number) {
      const year = Number(q.date.slice(0, 4));
      seq[year] = (seq[year] || 0) + 1;
      q.number = C.quoteNumber(year, seq[year]);
    }

    // Numéro d'abord, puis devis : en cas d'échec, rien n'est laissé à moitié écrit.
    if (!writeJSON(KEYS.seq, seq)) {
      rollback();
      return;
    }
    if (!writeJSON(KEYS.quotes, quotes)) {
      writeJSON(KEYS.seq, prevSeq);
      rollback();
      return;
    }
    setHeader(q);
    showToast(`Devis ${q.number} enregistré sur cet appareil.`);
    renderHome();
    renderList();
    refresh();
  }

  function onReset() {
    if (!window.confirm('Effacer le formulaire en cours ?')) return;
    startNewQuote();
  }

  /* ---------- calculs et aperçu ---------- */

  function totalRows(c) {
    const rows = [h('div', { class: 'sum-row' }, h('span', {}, 'Total brut HT'), h('b', {}, C.formatEuro(c.grossCents)))];
    if (c.discountCents > 0) {
      rows.push(h('div', { class: 'sum-row' }, h('span', {}, 'Remises'), h('b', {}, `− ${C.formatEuro(c.discountCents)}`)));
    }
    rows.push(h('div', { class: 'sum-row is-strong' }, h('span', {}, 'Total HT'), h('b', {}, C.formatEuro(c.htCents))));
    if (c.vatBreakdown.length) {
      c.vatBreakdown.forEach((b) =>
        rows.push(h('div', { class: 'sum-row' }, h('span', {}, `TVA ${formatRate(b.rate)}`), h('b', {}, C.formatEuro(b.taxCents))))
      );
    } else {
      rows.push(h('div', { class: 'sum-row' }, h('span', {}, 'TVA'), h('b', {}, 'non applicable')));
    }
    rows.push(h('div', { class: 'sum-row is-grand' }, h('span', {}, 'Total TTC'), h('b', {}, C.formatEuro(c.ttcCents))));
    if (c.depositCents > 0) {
      rows.push(h('div', { class: 'sum-row' }, h('span', {}, 'Acompte demandé'), h('b', {}, C.formatEuro(c.depositCents))));
      rows.push(h('div', { class: 'sum-row' }, h('span', {}, 'Solde à payer'), h('b', {}, C.formatEuro(c.balanceCents))));
    }
    return rows;
  }

  function buildSheet(q, c, co, vatEnabled, label) {
    const validUntil = C.addDays(q.date, q.validityDays || 30);
    const party = (kind, name, details) =>
      h('div', { class: 'party' }, h('p', { class: 'party-label' }, kind), h('p', { class: 'party-name' }, name), details.map((d) => h('p', {}, d)));
    const companyDetails = [
      co.owner && `Représenté par ${co.owner}`,
      co.address,
      [co.zip, co.city].filter(Boolean).join(' '),
      co.siret && `SIRET : ${co.siret}`,
      co.vat && `TVA intracommunautaire : ${co.vat}`,
      co.phone,
      co.email,
      co.web,
    ].filter(Boolean);
    const clientDetails = [
      q.client.company,
      q.client.address,
      [q.client.zip, q.client.city].filter(Boolean).join(' '),
      q.client.phone,
      q.client.email,
    ].filter(Boolean);

    const tableRows = q.lines.map((l, i) => {
      const lc = c.lines[i];
      const discount = C.toNumber(l.discount) || 0;
      const details = [
        discount > 0 && `Remise ${fmtNum(discount)} %`,
        lc.vat === C.NA ? 'TVA non applicable' : `TVA ${formatRate(lc.vat)}`,
      ]
        .filter(Boolean)
        .join(' · ');
      return h(
        'tr',
        {},
        h('td', {}, h('b', {}, l.designation || '—'), l.description && h('small', {}, l.description), h('small', {}, details)),
        h('td', { class: 'num' }, `${fmtNum(C.toNumber(l.qty))} ${l.unit}`),
        h('td', { class: 'num' }, C.formatEuro(Math.round((C.toNumber(l.price) || 0) * 100))),
        h('td', { class: 'num' }, C.formatEuro(lc.htCents))
      );
    });

    const conditions = [
      q.delivery && `Délai de réalisation : ${q.delivery}`,
      q.paymentTerms && `Modalités de paiement : ${q.paymentTerms}`,
      c.depositCents > 0 && `Acompte de ${C.formatEuro(c.depositCents)} à la commande, solde de ${C.formatEuro(c.balanceCents)}.`,
      q.conditions,
    ].filter(Boolean);

    return h(
      'div',
      { class: 'sheet-doc' },
      !co.name && h('p', { class: 'sheet-warning no-print' }, 'Complétez « Entreprise » avant d’envoyer le devis.'),
      h(
        'header',
        { class: 'sheet-head' },
        h('div', {}, h('p', { class: 'sheet-kind' }, 'DEVIS'), h('p', { class: 'sheet-number' }, label)),
        h(
          'dl',
          { class: 'sheet-meta' },
          h('dt', {}, 'Date'),
          h('dd', {}, fmtDate(q.date)),
          h('dt', {}, 'Valable jusqu’au'),
          h('dd', {}, fmtDate(validUntil))
        )
      ),
      h('div', { class: 'parties' }, party('Émetteur', co.name || 'Nom de l’entreprise', companyDetails), party('Client', q.client.name || 'Client', clientDetails)),
      h('section', { class: 'project' }, h('h3', {}, q.project.title || 'Objet du devis'), q.project.description && h('p', { class: 'project-desc' }, q.project.description)),
      h(
        'div',
        { class: 'table-scroll' },
        h(
          'table',
          { class: 'sheet-table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}, 'Désignation'),
              h('th', { class: 'num' }, 'Qté'),
              h('th', { class: 'num' }, 'PU HT'),
              h('th', { class: 'num' }, 'Total HT')
            )
          ),
          h('tbody', {}, tableRows)
        )
      ),
      h('div', { class: 'sheet-totals' }, totalRows(c)),
      conditions.length > 0 && h('section', { class: 'conditions' }, h('h4', {}, 'Conditions'), h('ul', {}, conditions.map((t) => h('li', {}, t)))),
      h(
        'section',
        { class: 'legal' },
        !vatEnabled && h('p', {}, 'TVA non applicable.'),
        co.legal && h('p', {}, co.legal),
        co.bank && h('p', {}, `Coordonnées bancaires : ${co.bank}`)
      ),
      h('section', { class: 'signature' }, h('p', {}, 'Bon pour accord, date et signature du client'), h('div', { class: 'sign-box' }))
    );
  }

  function renderTotals(c) {
    els.totals.replaceChildren(...totalRows(c));
  }

  function refresh() {
    const data = readForm();
    const vatEnabled = currentVatEnabled();
    const computed = C.computeQuote({ lines: data.lines, vatEnabled, deposit: data.deposit });
    renderTotals(computed);
    computed.lines.forEach((c, i) => {
      const card = els.lines.children[i];
      if (card) card.querySelector('.line-total-value').textContent = C.formatEuro(c.htCents);
    });
    els.sheet.replaceChildren(buildSheet(data, computed, company, vatEnabled, numberLabel(currentQuote())));
  }

  function openPreview() {
    refresh();
    els.preview.classList.add('is-open');
    els.preview.scrollTop = 0;
  }

  function closePreview() {
    els.preview.classList.remove('is-open');
  }

  function previewQuote(id) {
    openQuote(id);
    openPreview();
  }

  /* ---------- dictée vocale ---------- */

  function voiceError(code) {
    const messages = {
      'not-allowed': 'Accès au microphone refusé. Autorisez-le dans les réglages du navigateur.',
      'service-not-allowed': 'La dictée n’est pas autorisée sur ce navigateur.',
      'no-speech': 'Aucune voix détectée.',
      network: 'Erreur réseau pendant la dictée.',
    };
    return messages[code] || `Dictée interrompue (${code}).`;
  }

  function setVoiceState(on) {
    els.voiceBtn.textContent = on ? 'Arrêter la dictée' : 'Démarrer la dictée';
    els.voiceBtn.setAttribute('aria-pressed', String(on));
    els.voiceStatus.classList.toggle('is-listening', on);
  }

  function setupVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      els.voiceBtn.disabled = true;
      els.voiceStatus.textContent = 'Dictée indisponible sur ce navigateur. Utilisez la dictée du clavier.';
      return;
    }
    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onstart = () => {
      listening = true;
      setVoiceState(true);
      els.voiceStatus.textContent = 'Écoute en cours…';
    };
    rec.onend = () => {
      listening = false;
      setVoiceState(false);
      els.voiceStatus.textContent = 'Dictée terminée';
    };
    rec.onerror = (e) => {
      listening = false;
      setVoiceState(false);
      els.voiceStatus.textContent = voiceError(e.error);
    };
    rec.onresult = (e) => {
      let text = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) text += e.results[i][0].transcript + ' ';
      }
      if (!text.trim()) return;
      const field = els.form.elements.description;
      field.value = (field.value + ' ' + text).trim();
      refresh();
    };
    // Le micro ne s'active que sur un clic explicite de l'utilisateur.
    els.voiceBtn.addEventListener('click', () => {
      if (listening) {
        rec.stop();
        return;
      }
      try {
        rec.start();
      } catch {
        els.voiceStatus.textContent = 'Impossible de démarrer la dictée. Vérifiez l’autorisation du microphone.';
      }
    });
  }

  /* ---------- accueil et liste ---------- */

  function renderHome() {
    $('statCount').textContent = quotes.length;
    $('statDrafts').textContent = quotes.filter((q) => q.status === 'brouillon').length;
    $('statLast').textContent = quotes.length ? C.formatEuro(totalTtc(quotes[0])) : '—';
    if (!quotes.length) {
      els.recent.replaceChildren(h('p', { class: 'empty' }, 'Aucun devis pour le moment.'));
      return;
    }
    els.recent.replaceChildren(...quotes.slice(0, 3).map((q) => quoteItem(q, true)));
  }

  function setStatus(id, status) {
    const q = quotes.find((x) => x.id === id);
    if (!q) return;
    const previous = q.status;
    q.status = status;
    q.updatedAt = new Date().toISOString();
    if (!writeJSON(KEYS.quotes, quotes)) {
      q.status = previous;
      showToast('Enregistrement impossible : statut non modifié.', true);
    }
    renderList();
    renderHome();
    if (editingId === id) setHeader(q);
  }

  function deleteQuote(id) {
    const q = quotes.find((x) => x.id === id);
    if (!q) return;
    if (!window.confirm(`Supprimer le devis ${q.number || ''} ? Cette action est définitive.`)) return;
    const next = quotes.filter((x) => x.id !== id);
    if (!writeJSON(KEYS.quotes, next)) {
      showToast('Suppression impossible : stockage indisponible.', true);
      return;
    }
    quotes = next;
    if (editingId === id) startNewQuote();
    renderHome();
    renderList();
    showToast('Devis supprimé.');
  }

  function quoteItem(q, compact) {
    const c = C.computeQuote({ lines: q.lines || [], vatEnabled: q.vatEnabled !== false, deposit: q.deposit });
    const validUntil = C.addDays(q.date, q.validityDays ?? 30);
    const expired = ['brouillon', 'envoyé'].includes(q.status) && C.isExpired(validUntil, todayIso());
    const main = h(
      'div',
      { class: 'quote-main' },
      h('strong', {}, `${numberLabel(q)} · ${(q.project && q.project.title) || 'Sans objet'}`),
      h('small', {}, `${(q.client && q.client.name) || 'Client non renseigné'} · ${fmtDate(q.date)} · ${C.formatEuro(c.ttcCents)}`),
      h(
        'span',
        { class: 'badges' },
        h('span', { class: 'badge' }, STATUS[q.status] || q.status),
        expired && h('span', { class: 'badge is-expired' }, 'Expiré')
      )
    );
    if (compact) {
      return h('article', { class: 'quote-item' }, main, h('button', { class: 'secondary', type: 'button', onclick: () => openQuote(q.id) }, 'Ouvrir'));
    }
    const statusSelect = h(
      'select',
      { 'aria-label': 'Statut du devis', class: 'status-select', onchange: (e) => setStatus(q.id, e.target.value) },
      Object.entries(STATUS).map(([value, text]) => h('option', { value, selected: value === q.status ? true : null }, text))
    );
    return h(
      'article',
      { class: 'quote-item' },
      main,
      h(
        'div',
        { class: 'quote-actions' },
        statusSelect,
        h('button', { class: 'secondary', type: 'button', onclick: () => openQuote(q.id) }, 'Modifier'),
        h('button', { class: 'secondary', type: 'button', onclick: () => previewQuote(q.id) }, 'Aperçu'),
        h('button', { class: 'secondary', type: 'button', onclick: () => duplicateQuote(q.id) }, 'Dupliquer'),
        h('button', { class: 'danger', type: 'button', onclick: () => deleteQuote(q.id) }, 'Supprimer')
      )
    );
  }

  function renderList() {
    const term = $('search').value.trim().toLowerCase();
    const status = $('statusFilter').value;
    const order = $('sort').value;
    let items = quotes.filter((q) => {
      if (status && q.status !== status) return false;
      if (!term) return true;
      return [numberLabel(q), q.client && q.client.name, q.client && q.client.company, q.project && q.project.title].some((v) =>
        String(v || '').toLowerCase().includes(term)
      );
    });
    items = items.slice().sort((a, b) => (order === 'asc' ? (a.date || '').localeCompare(b.date || '') : (b.date || '').localeCompare(a.date || '')));
    if (!items.length) {
      els.list.replaceChildren(h('p', { class: 'empty' }, quotes.length ? 'Aucun devis ne correspond à la recherche.' : 'Aucun devis enregistré pour le moment.'));
      return;
    }
    els.list.replaceChildren(...items.map((q) => quoteItem(q, false)));
  }

  /* ---------- entreprise ---------- */

  function fillCompany() {
    const f = els.companyForm.elements;
    Object.entries(COMPANY_FIELDS).forEach(([name, key]) => {
      f[name].value = company[key] || '';
    });
    f.coRegime.value = company.regime || 'assujetti';
  }

  function onSaveCompany(event) {
    event.preventDefault();
    const f = els.companyForm.elements;
    const next = {};
    Object.entries(COMPANY_FIELDS).forEach(([name, key]) => {
      next[key] = f[name].value.trim();
    });
    next.regime = f.coRegime.value === 'non-assujetti' ? 'non-assujetti' : 'assujetti';
    const errors = [];
    if (!next.name) errors.push('Indiquez le nom commercial de l’entreprise.');
    if (next.email && !EMAIL.test(next.email)) errors.push('L’adresse email de l’entreprise semble invalide.');
    if (errors.length) {
      showMessages(els.companyMessages, errors, true);
      return;
    }
    if (!writeJSON(KEYS.company, next)) {
      showToast('Enregistrement impossible : stockage indisponible.', true);
      return;
    }
    company = next;
    showMessages(els.companyMessages, []);
    renderLines();
    showToast('Profil enregistré.');
  }

  function exportData() {
    const payload = {
      app: 'DEVIA 2.0',
      version: 2,
      exportedAt: new Date().toISOString(),
      company,
      seq,
      quotes,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `devia-sauvegarde-${todayIso()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- démarrage ---------- */

  function wire() {
    $('newQuote').addEventListener('click', () => {
      startNewQuote();
      location.hash = '#devis';
      show('devis');
    });
    document.querySelectorAll('[data-nav-go]').forEach((button) => {
      button.addEventListener('click', () => {
        location.hash = '#' + button.dataset.navGo;
      });
    });
    $('addLine').addEventListener('click', addLine);
    els.form.addEventListener('submit', onSave);
    els.form.addEventListener('input', refresh);
    els.form.addEventListener('change', refresh);
    $('reset').addEventListener('click', onReset);
    $('openPreview').addEventListener('click', openPreview);
    $('closePreview').addEventListener('click', closePreview);
    $('printQuote').addEventListener('click', () => window.print());
    ['search', 'statusFilter', 'sort'].forEach((id) => $(id).addEventListener('input', renderList));
    els.companyForm.addEventListener('submit', onSaveCompany);
    $('exportData').addEventListener('click', exportData);
    window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  }

  function init() {
    loadAll();
    wire();
    setupVoice();
    startNewQuote();
    show(location.hash.slice(1) || 'accueil');
  }

  init();
})();
