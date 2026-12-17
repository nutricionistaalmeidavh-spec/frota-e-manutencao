import React, { useRef, useState, useEffect } from 'react';

export async function preparePhoto(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw Error('Selecione uma imagem JPG, PNG ou WebP de até 12 MB.');
  const img = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (const size of [1100, 850, 650, 450, 300]) {
      const ratio = Math.min(1, size / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * ratio));
      canvas.height = Math.max(1, Math.round(img.height * ratio));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.8, 0.65, 0.5, 0.35]) {
        const data = canvas.toDataURL('image/jpeg', q);
        if (data.length <= 95000) return data;
      }
    }
    throw Error('Não foi possível reduzir a imagem.');
  } finally {
    img.close();
  }
}
const money = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((v ?? 0) / 100);
export async function buildCommercialPdf(order, customer, company) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle((company?.name || 'ArtiSys') + ' — OS ' + order.id);
  doc.setAuthor(company?.name || 'ArtiSys');
  let logo = null;
  if (company?.logo)
    logo = company.logo.startsWith('data:image/png')
      ? await doc.embedPng(company.logo)
      : await doc.embedJpg(company.logo);
  let page, y;
  const newPage = () => {
    page = doc.addPage([595.28, 841.89]);
    y = 790;
    if (logo) {
      const scale = Math.min(85 / logo.width, 42 / logo.height);
      page.drawImage(logo, { x: 468, y: 774, width: logo.width * scale, height: logo.height * scale });
    }
    page.drawText(safe(company?.name || 'ARTISYS / FROTA E MANUTENÇÃO').slice(0, 65), {
      x: 42,
      y,
      size: 11,
      font: bold,
      color: rgb(0.12, 0.3, 0.4),
    });
    y -= 50;
  };
  const safe = (s) =>
    Array.from(String(s ?? '—'))
      .map((c) => {
        try {
          font.encodeText(c);
          return c;
        } catch {
          return '?';
        }
      })
      .join('');
  const line = (value, { strong = false, size = 11 } = {}) => {
    const face = strong ? bold : font;
    const max = 510;
    let text = '';
    const write = (t) => {
      if (y < 55) newPage();
      page.drawText(t, { x: 42, y, size, font: face });
      y -= size + 7;
    };
    for (const char of safe(value)) {
      if (char === '\n') {
        write(text);
        text = '';
        continue;
      }
      if (face.widthOfTextAtSize(text + char, size) > max) {
        write(text);
        text = '';
      }
      text += char;
    }
    if (text) write(text);
  };
  newPage();
  if (company) {
    line([company.taxId ? 'CPF/CNPJ: ' + company.taxId : '', company.phone, company.email].filter(Boolean).join(' · '));
    if (company.address) line(company.address);
  }
  line(order.status === 'completed' ? 'ORDEM DE SERVIÇO CONCLUÍDA' : 'ORÇAMENTO / ORDEM DE SERVIÇO', {
    strong: true,
    size: 16,
  });
  line('Identificador: ' + order.id);
  line('Cliente: ' + (customer?.name ?? order.customerId));
  line('CPF/CNPJ: ' + (customer?.taxId || '—'));
  line('Veículo: ' + order.assetId + '  |  Equipamento: ' + (order.equipmentId || '—'));
  line('Serviço: ' + order.description);
  line('Endereço: ' + order.address);
  line('Operador: ' + order.operator);
  line('Ajudantes: ' + (order.helpers || '—'));
  line('Agendado: ' + new Date(order.scheduledAt).toLocaleString('pt-BR'));
  line(
    'Modalidade: ' +
      { fixed: 'Valor fechado', hour: 'Por hora', day: 'Por diária', km: 'Por km' }[order.billingMode ?? 'fixed'],
  );
  line('Valor: ' + money(order.priceMinor), { strong: true });
  if (order.status === 'completed') {
    line('Horas executadas: ' + order.workedHours);
    line('Conclusão: ' + new Date(order.completedAt).toLocaleString('pt-BR'));
    line('Vencimento: ' + new Date(order.dueDate).toLocaleDateString('pt-BR'));
    line('Relato: ' + (order.executionNotes || '—'));
  }
  for (const e of order.evidence ?? []) {
    const img = e.data.startsWith('data:image/png') ? await doc.embedPng(e.data) : await doc.embedJpg(e.data);
    const scale = Math.min(1, 480 / img.width, 220 / img.height);
    const w = img.width * scale,
      h = img.height * scale;
    if (y < h + 80) newPage();
    line(e.kind === 'signature' ? 'Assinatura de ' + e.signer : 'Foto da execução', { strong: true });
    line(new Date(e.createdAt).toLocaleString('pt-BR'), { size: 9 });
    page.drawImage(img, { x: 42, y: y - h, width: w, height: h });
    y -= h + 24;
  }
  return doc.save();
}
async function downloadPdf(order, customer, company) {
  const bytes = await buildCommercialPdf(order, customer, company),
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })),
    a = document.createElement('a');
  a.href = url;
  a.download = 'OS-' + order.id.replace(/[^A-Za-z0-9_-]/g, '_') + '.pdf';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function CommercialEvidence({ backend, auth, record, onChanged, company }) {
  const order = record?.payload ?? record,
    canvas = useRef(null),
    drawing = useRef(false),
    [signed, setSigned] = useState(false),
    [signer, setSigner] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(null);
  useEffect(() => {
    let alive = true;
    setLoaded(null);
    if (!record) return;
    backend
      .action({ screenId: 'service-orders', action: 'evidence', auth, input: { id: record.payload?.id ?? record.id } })
      .then((v) => {
        if (alive) setLoaded(v);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [backend, auth, record]);
  const id = order?.id;
  useEffect(() => {
    setSigned(false);
    setSigner('');
    setError('');
    const c = canvas.current;
    if (c) {
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
    }
  }, [id]);
  if (!order) return null;
  const attach = async (kind, data, signer) => {
    await backend.action({
      screenId: 'service-orders',
      action: 'attach',
      auth,
      input: { id, kind, data, signer, expectedVersion: record.version },
    });
    await onChanged();
  };
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const point = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * e.currentTarget.width) / r.width,
      ((e.clientY - r.top) * e.currentTarget.height) / r.height,
    ];
  };
  const start = (e) => {
    if (busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = e.currentTarget.getContext('2d'),
      p = point(e);
    ctx.beginPath();
    ctx.moveTo(...p);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#111';
  };
  const move = (e) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext('2d');
    ctx.lineTo(...point(e));
    ctx.stroke();
    setSigned(true);
  };
  const clear = () => {
    const c = canvas.current,
      ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    setSigned(false);
  };
  return (
    <section className="content-panel">
      <h3>Documentação da ordem de serviço</h3>
      <p>
        {order.description} · {order.operator}
      </p>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      <button
        className="secondary"
        disabled={busy || !loaded}
        onClick={() =>
          run(async () => {
            const r = await backend.load({ screenId: 'customers', auth });
            const customer = r.rows.find((x) => x.payload.id === order.customerId)?.payload;
            if (!loaded) throw Error('Aguarde o carregamento das evidências.');
            await downloadPdf({ ...order, evidence: loaded }, customer, company);
          })
        }
      >
        Baixar PDF da OS / orçamento
      </button>
      {order.status === 'in-progress' && (
        <>
          <label>
            Foto da execução
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) run(async () => attach('photo', await preparePhoto(f)));
              }}
            />
          </label>
          {!(order.evidence ?? []).some((e) => e.kind === 'signature') && (
            <>
              <label>
                Nome do assinante
                <input value={signer} onChange={(e) => setSigner(e.target.value)} disabled={busy} />
              </label>
              <canvas
                ref={canvas}
                width={560}
                height={180}
                aria-label="Área para assinatura"
                style={{
                  width: '100%',
                  maxWidth: 560,
                  border: '1px solid #8090a0',
                  background: '#fff',
                  touchAction: 'none',
                }}
                onPointerDown={start}
                onPointerMove={move}
                onPointerUp={() => (drawing.current = false)}
                onPointerCancel={() => (drawing.current = false)}
              />
              <div className="panel-actions">
                <button className="secondary" onClick={clear} disabled={busy}>
                  Limpar assinatura
                </button>
                <button
                  className="primary"
                  disabled={busy || !signed || !signer.trim()}
                  onClick={() => run(() => attach('signature', canvas.current.toDataURL('image/png'), signer.trim()))}
                >
                  Salvar assinatura
                </button>
              </div>
            </>
          )}
        </>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {(loaded ?? []).map((e) => (
          <figure key={e.id} style={{ margin: 0, maxWidth: 240 }}>
            <img
              src={e.data}
              alt={e.kind === 'photo' ? 'Foto da execução' : 'Assinatura de ' + e.signer}
              style={{ maxWidth: '100%', maxHeight: 160 }}
            />
            <figcaption>
              {e.kind === 'photo' ? 'Foto' : e.signer} · {new Date(e.createdAt).toLocaleString('pt-BR')}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
