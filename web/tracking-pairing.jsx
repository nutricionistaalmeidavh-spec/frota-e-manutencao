import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { trackingPairingUrl } from '../src/tracking-pairing.js';

/** Credenciais do celular recém-vinculado. O chamador oculta após dois minutos. */
export function PairingCard({ pair, onHide }) {
  const pairingUrl = trackingPairingUrl(pair);
  return (
    <div className="tracking-pair">
      <h3>Configurar Traccar Client</h3>
      <p>O identificador e o QR ficam visíveis por até dois minutos. Ocultá-los não revoga o dispositivo.</p>
      <p>
        Instale o aplicativo oficial para Android ou iOS. Informe os dados abaixo e autorize localização em segundo
        plano durante o expediente. O identificador é um segredo; compartilhe apenas com o motorista responsável.
      </p>
      <label>
        Identificador
        <input readOnly value={pair.identifier} onFocus={(e) => e.target.select()} />
      </label>
      <label>
        URL do servidor
        <input readOnly value={pair.serverUrl || 'Configure primeiro o endereço HTTPS no desktop.'} />
      </label>
      {pairingUrl && (
        <div>
          <QRCodeSVG
            value={pairingUrl}
            size={220}
            marginSize={4}
            level="M"
            role="img"
            aria-label="QR de configuração do Traccar Client"
          />
          <p>
            Abra o leitor QR dentro do Traccar Client e confira a configuração antes de ativar. Não compartilhe o QR
            publicamente.
          </p>
        </div>
      )}
      <p>
        Ative armazenamento offline e use intervalo inicial de 30–60 segundos. Confira a primeira posição na tabela.
        Este identificador não será mostrado novamente; para substituí-lo, revogue e vincule.
      </p>
      <button className="secondary" onClick={onHide}>
        Ocultar credenciais
      </button>
    </div>
  );
}
