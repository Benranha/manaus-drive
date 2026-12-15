// Loja do jogo: compras dentro do app pelo Google Play Billing (plugin @capgo/native-purchases).
// Só funciona no app instalado pela Play Store. No navegador a loja aparece, mas os botões ficam desligados.
import { Capacitor } from '@capacitor/core';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { CARS } from './cars.js';

// Os IDs precisam existir iguais no Play Console (Monetizar > Produtos > Produtos no app).
export const CATALOG = [
  { id: 'cr_30k', kind: 'credits', amount: 30000, name: 'Pacote Básico', desc: '30.000 créditos', fallback: 'R$ 4,99' },
  { id: 'cr_100k', kind: 'credits', amount: 100000, name: 'Pacote Turbo', desc: '100.000 créditos', fallback: 'R$ 12,99', tag: 'Mais vendido' },
  { id: 'cr_350k', kind: 'credits', amount: 350000, name: 'Pacote Festival', desc: '350.000 créditos', fallback: 'R$ 34,99', tag: 'Melhor valor' },
  { id: 'all_cars', kind: 'unlock', name: 'Garagem completa', desc: 'Libera todos os carros do jogo para sempre', fallback: 'R$ 24,99' },
];

export const billingAvailable = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export class Store {
  constructor(save, onChange) { this.save = save; this.onChange = onChange; this.prices = {}; this.ready = false; this.busy = false; }

  async init() {
    if (!billingAvailable()) return;
    try {
      const { isBillingSupported } = await NativePurchases.isBillingSupported();
      if (!isBillingSupported) return;
      const { products } = await NativePurchases.getProducts({ productIdentifiers: CATALOG.map((p) => p.id), productType: PURCHASE_TYPE.INAPP });
      for (const p of products) this.prices[p.identifier] = p.priceString;
      this.ready = true;
      await this.restore();
    } catch (e) { console.warn('loja indisponível', e); }
  }

  price(id) { return this.prices[id] || CATALOG.find((p) => p.id === id)?.fallback || ''; }

  // devolve ao jogador o que ele já comprou e não ficou salvo (reinstalação, aparelho novo)
  async restore() {
    try {
      const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP });
      for (const t of purchases || []) if (t.productIdentifier === 'all_cars') this.grant('all_cars', t.transactionId);
    } catch (e) { console.warn('restaurar compras', e); }
  }

  // entrega o item uma única vez por transação (evita crédito em dobro)
  grant(id, txId) {
    const p = CATALOG.find((x) => x.id === id);
    if (!p) return false;
    const key = `${id}:${txId || Date.now()}`;
    this.save.granted ||= [];
    if (this.save.granted.includes(key) || (p.kind === 'unlock' && this.save.unlockedAll)) return false;
    this.save.granted.push(key);
    if (p.kind === 'credits') this.save.cr += p.amount;
    else { this.save.unlockedAll = true; for (const c of CARS) if (!this.save.owned.includes(c.id)) this.save.owned.push(c.id); }
    this.onChange(p);
    return true;
  }

  async buy(id) {
    const p = CATALOG.find((x) => x.id === id);
    if (!p || this.busy || !this.ready) return { ok: false, msg: 'Loja indisponível no momento' };
    this.busy = true;
    try {
      const tx = await NativePurchases.purchaseProduct({ productIdentifier: id, productType: PURCHASE_TYPE.INAPP, isConsumable: p.kind === 'credits', quantity: 1 });
      this.grant(id, tx.transactionId);
      return { ok: true, product: p };
    } catch (e) {
      const m = String(e?.message || e);
      return { ok: false, msg: /cancel/i.test(m) ? 'Compra cancelada' : 'Não foi possível concluir a compra' };
    } finally { this.busy = false; }
  }
}
