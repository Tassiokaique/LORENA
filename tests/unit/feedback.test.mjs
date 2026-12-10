import test from 'node:test';
import assert from 'node:assert/strict';
import {
  notify,
  notifySuccess,
  notifyError,
  notifyWarning,
  notifyInfo,
  dismissToast,
  subscribeToasts,
  subscribeConfirm,
  resolveConfirm,
  confirmAction,
} from '../../src/lib/feedback.js';

test('feedback: notify helpers emitem toasts tipados e dismissToast os remove sem timers pendentes', () => {
  const snapshots = [];
  const unsubscribe = subscribeToasts((list) => {
    snapshots.push(list);
  });

  const id1 = notifySuccess('Paciente salvo com sucesso', { durationMs: 0 });
  const id2 = notifyError('Falha de rede', { durationMs: 0 });
  const id3 = notifyWarning('Campo obrigatório', { durationMs: 0 });
  const id4 = notifyInfo('Modo offline ativo', { durationMs: 0 });

  assert.ok(id1 && id2 && id3 && id4);
  const current = snapshots.at(-1);
  assert.equal(current.length, 4);
  assert.deepEqual(
    current.map((t) => [t.type, t.message]),
    [
      ['success', 'Paciente salvo com sucesso'],
      ['error', 'Falha de rede'],
      ['warning', 'Campo obrigatório'],
      ['info', 'Modo offline ativo'],
    ]
  );

  dismissToast(id1);
  dismissToast(id2);
  dismissToast(id3);
  dismissToast(id4);

  assert.equal(snapshots.at(-1).length, 0);
  unsubscribe();
});

test('feedback: ignora mensagens vazias e limita pilha a 5 toasts', () => {
  let latest = [];
  const unsubscribe = subscribeToasts((list) => {
    latest = list;
  });

  assert.equal(notify('   ', { durationMs: 0 }), '');
  assert.equal(latest.length, 0);

  const ids = [];
  for (let i = 1; i <= 7; i += 1) {
    ids.push(notifyInfo(`Aviso ${i}`, { durationMs: 0 }));
  }

  assert.equal(latest.length, 5);
  assert.deepEqual(
    latest.map((t) => t.message),
    ['Aviso 3', 'Aviso 4', 'Aviso 5', 'Aviso 6', 'Aviso 7']
  );

  for (const id of ids) {
    dismissToast(id);
  }
  assert.equal(latest.length, 0);
  unsubscribe();
});

test('feedback: confirmAction resolve true ou false via listener inscrito', async () => {
  const dialogs = [];
  const unsubscribe = subscribeConfirm((dialog) => {
    dialogs.push(dialog);
  });

  const p1 = confirmAction({
    title: 'Excluir consulta?',
    message: 'Esta ação não pode ser desfeita.',
    confirmLabel: 'Excluir',
    variant: 'danger',
  });
  assert.equal(dialogs.at(-1).title, 'Excluir consulta?');
  assert.equal(dialogs.at(-1).variant, 'danger');
  resolveConfirm(true);
  assert.equal(await p1, true);
  assert.equal(dialogs.at(-1), null);

  const p2 = confirmAction({ message: 'Cancelar edição?' });
  assert.equal(dialogs.at(-1).message, 'Cancelar edição?');
  resolveConfirm(false);
  assert.equal(await p2, false);
  assert.equal(dialogs.at(-1), null);

  unsubscribe();
});

test('feedback: confirmAction retorna true por fallback quando não há listener nem window.confirm', async () => {
  const result = await confirmAction({ message: 'Sem host montado' });
  assert.equal(result, true);
});
