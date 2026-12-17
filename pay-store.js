// App B専用の報酬支払ストア。認証・エラー処理は既存の stockApi / GAS_URL に任せる。
(function (root) {
  'use strict';
  const START_DATE = '2026-12-17';
  const PAYMENT_VERSION = 1;

  function resolveApi() {
    if (root.stockApi && typeof root.stockApi === 'function') return root.stockApi;
    if (typeof stockApi === 'function') return stockApi;
    return null;
  }

  function resolveGasUrl() {
    if (typeof root.GAS_URL === 'string' && root.GAS_URL) return root.GAS_URL;
    if (typeof GAS_URL === 'string' && GAS_URL) return GAS_URL;
    return '';
  }

  function callApi(url, options) {
    const api = resolveApi();
    if (!api) return Promise.reject(new Error('stockApiが読み込まれていません'));
    if (!url) return Promise.reject(new Error('GAS_URLが設定されていません'));
    return Promise.resolve(options === undefined ? api(url) : api(url, options));
  }

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function requireDate(value) {
    if (!validDate(value)) throw new Error('日付が不正です');
    return value;
  }

  function normalizePayment(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('報酬支払一覧の形式が不正です');
    }
    const date = requireDate(row.date);
    if (typeof row.uchi !== 'string' || !row.uchi.trim()) {
      throw new Error('報酬支払一覧の打ち手が不正です');
    }
    if (!Number.isSafeInteger(row.amount) || row.amount <= 0) {
      throw new Error('報酬支払一覧の金額が不正です');
    }
    return {date: date, uchi: row.uchi, amount: row.amount};
  }

  const UNSUPPORTED = '報酬支払いに対応したサーバーに更新してください';

  function isUnknownAction(value) {
    return /不明なアクション/.test(String(value || ''));
  }

  async function list() {
    const url = resolveGasUrl() + '?action=listPayments';
    let result;
    try {
      result = await callApi(url);
    } catch (error) {
      if (error && isUnknownAction(error.message)) throw new Error(UNSUPPORTED);
      throw error;
    }
    if (!result || typeof result !== 'object' || result.success === false) {
      const message = result && result.error;
      if (!message || isUnknownAction(message)) throw new Error(UNSUPPORTED);
      throw new Error(message);
    }
    // 旧GASは paymentVersion を返さない。空配列として扱わず未対応エラーにする。
    if (result.paymentVersion !== PAYMENT_VERSION || !Array.isArray(result.payments)) {
      throw new Error(UNSUPPORTED);
    }
    if (result.startDate !== undefined && result.startDate !== START_DATE) {
      throw new Error('報酬支払の開始日がサーバーと一致しません');
    }
    return result.payments.map(normalizePayment);
  }

  async function set(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('入力が不正です');
    const date = requireDate(input.date);
    if (typeof input.uchi !== 'string' || !input.uchi.trim()) throw new Error('打ち手を入力してください');
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new Error('金額は0円より大きい整数で指定してください');
    }
    if (typeof input.paid !== 'boolean') throw new Error('支払状態は真偽値で指定してください');
    const body = {
      action: 'setPayment',
      date: date,
      uchi: input.uchi.trim(),
      amount: input.amount,
      paid: input.paid
    };
    let result;
    try {
      result = await callApi(resolveGasUrl(), {
        method: 'POST',
        redirect: 'follow',
        headers: {'Content-Type': 'text/plain'},
        body: JSON.stringify(body)
      });
    } catch (error) {
      if (error && isUnknownAction(error.message)) throw new Error(UNSUPPORTED);
      throw error;
    }
    if (result && typeof result === 'object' && result.success === false) {
      const message = result.error;
      if (!message || isUnknownAction(message)) throw new Error(UNSUPPORTED);
      throw new Error(message);
    }
    if (!result || result.success !== true || result.paymentVersion !== PAYMENT_VERSION) {
      throw new Error(UNSUPPORTED);
    }
  }

  root.payStore = {
    startDate: START_DATE,
    list: list,
    set: set
  };
})(typeof window !== 'undefined' ? window : globalThis);
