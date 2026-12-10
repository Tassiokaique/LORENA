import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filtrarTransacoes,
  deslocarMesISO,
  formatarMesAnoLabel,
  gerarCsvFinanceiro,
} from '../../src/lib/financeiroService.js';

describe('Filtros mensais e exportação CSV de financeiroService.js', () => {
  const pacientes = [
    { id: 'p1', nome: 'Maria Fernanda' },
    { id: 'p2', nome: 'Carlos Eduardo' },
  ];

  const transacoes = [
    {
      id: 't1',
      data: '2026-12-05',
      descricao: 'Clareamento a Laser',
      categoria: 'Procedimento',
      tipo: 'entrada',
      valor: 1250.5,
      paciente_id: 'p1',
    },
    {
      id: 't2',
      data: '2026-12-08',
      descricao: 'Compra de Resinas',
      categoria: 'Material',
      tipo: 'saida',
      valor: 320,
      paciente_id: null,
    },
    {
      id: 't3',
      data: '2026-11-22',
      descricao: 'Restauração Molar',
      categoria: 'Procedimento',
      tipo: 'entrada',
      valor: 450,
      paciente_id: 'p2',
    },
  ];

  it('filtrarTransacoes combina filtro mensal, tipo, categoria e busca por nome de paciente resolvido', () => {
    const dezembro = filtrarTransacoes(transacoes, { mes: '2026-12', pacientes });
    assert.deepEqual(dezembro.map((t) => t.id), ['t1', 't2']);

    const buscaPaciente = filtrarTransacoes(transacoes, {
      mes: 'todos',
      busca: 'maria fernanda',
      pacientes,
    });
    assert.deepEqual(buscaPaciente.map((t) => t.id), ['t1']);

    const combo = filtrarTransacoes(transacoes, {
      mes: '2026-11',
      tipo: 'entrada',
      categoria: 'Procedimento',
      busca: 'carlos',
      pacientes,
    });
    assert.deepEqual(combo.map((t) => t.id), ['t3']);
  });

  it('deslocarMesISO e formatarMesAnoLabel tratam avanço, retrocesso e virada de ano', () => {
    assert.equal(deslocarMesISO('2026-01', -1), '2025-12');
    assert.equal(deslocarMesISO('2026-12', 1), '2027-01');
    assert.equal(deslocarMesISO('2026-12', -2), '2026-10');

    assert.equal(formatarMesAnoLabel('2026-12'), 'Dezembro / 2026');
    assert.equal(formatarMesAnoLabel('2026-01'), 'Janeiro / 2026');
    assert.equal(formatarMesAnoLabel('todos'), 'Todos os períodos');
    assert.equal(formatarMesAnoLabel(''), 'Todos os períodos');
  });

  it('gerarCsvFinanceiro inclui BOM UTF-8, formato BR, escape de separadores e proteção contra CSV injection', () => {
    const linhasEspeciais = [
      {
        data: '2026-12-10',
        descricao: '=SUM(A1:A2); "Urgência"',
        categoria: 'Procedimento',
        tipo: 'entrada',
        valor: 1250.5,
        paciente_id: 'p1',
      },
      {
        data: '2026-12-11',
        descricao: 'Luvas descartáveis',
        categoria: 'Material',
        tipo: 'saida',
        valor: 89.9,
        paciente_id: null,
      },
    ];

    const csv = gerarCsvFinanceiro(linhasEspeciais, pacientes);
    assert.ok(csv.startsWith('\uFEFF'));

    const linhas = csv.slice(1).split('\r\n');
    assert.equal(linhas.length, 3);
    assert.equal(linhas[0], 'Data;Descrição;Paciente;Categoria;Tipo;Valor');
    assert.equal(
      linhas[1],
      '10/12/2026;"\'=SUM(A1:A2); ""Urgência""";Maria Fernanda;Procedimento;Entrada;1250,50'
    );
    assert.equal(
      linhas[2],
      '11/12/2026;Luvas descartáveis;;Material;Saída;-89,90'
    );
  });
});
