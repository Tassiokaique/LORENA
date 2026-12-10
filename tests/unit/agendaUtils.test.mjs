import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  obterSemanaDaData,
  formatarIntervaloSemana,
  horarioParaMinutos,
  detectarConflitoHorario,
  agruparConsultasPorDia,
} from '../../src/lib/agendaUtils.js';

describe('agendaUtils.js', () => {
  it('obterSemanaDaData retorna Segunda a Domingo mesmo quando data é domingo ou vira de mês/ano', () => {
    // 2026-12-13 é domingo -> semana deve ser 07/12 (Seg) a 13/12 (Dom)
    const semanaDom = obterSemanaDaData('2026-12-13', '2026-12-10');
    assert.equal(semanaDom.length, 7);
    assert.deepEqual(
      semanaDom.map((d) => [d.iso, d.diaSemanaCurto]),
      [
        ['2026-12-07', 'Seg'],
        ['2026-12-08', 'Ter'],
        ['2026-12-09', 'Qua'],
        ['2026-12-10', 'Qui'],
        ['2026-12-11', 'Sex'],
        ['2026-12-12', 'Sáb'],
        ['2026-12-13', 'Dom'],
      ]
    );
    assert.equal(semanaDom[3].isHoje, true);
    assert.equal(semanaDom[6].isSelecionada, true);
    assert.equal(semanaDom[0].isHoje, false);
    assert.equal(formatarIntervaloSemana(semanaDom), '07/12 a 13/12/2026');

    // Virada de ano: 2027-01-01 (sexta-feira) -> Seg 2026-12-28 a Dom 2027-01-03
    const viradaAno = obterSemanaDaData('2027-01-01', '2026-12-31');
    assert.equal(viradaAno[0].iso, '2026-12-28');
    assert.equal(viradaAno[6].iso, '2027-01-03');
    assert.equal(formatarIntervaloSemana(viradaAno), '28/12 a 03/01/2027');
  });

  it('horarioParaMinutos converte formatos válidos e rejeita inválidos', () => {
    assert.equal(horarioParaMinutos('09:00'), 540);
    assert.equal(horarioParaMinutos('14:30:00'), 870);
    assert.equal(horarioParaMinutos('00:00'), 0);
    assert.equal(horarioParaMinutos('23:59'), 1439);
    assert.ok(Number.isNaN(horarioParaMinutos('24:00')));
    assert.ok(Number.isNaN(horarioParaMinutos('12:99')));
    assert.ok(Number.isNaN(horarioParaMinutos('invalido')));
    assert.ok(Number.isNaN(horarioParaMinutos(null)));
  });

  it('detectarConflitoHorario identifica sobreposições reais e ignora encostados, cancelados, faltas e ignoreId', () => {
    const consultas = [
      { id: 'c1', data: '2026-12-10', horario: '09:00', duracao_minutos: 60, status: 'Agendado' },
      { id: 'c2', data: '2026-12-10', horario: '10:30', duracao_minutos: 30, status: 'Cancelado' },
      { id: 'c3', data: '2026-12-10', horario: '11:00', duracao_minutos: 60, status: 'Faltou' },
      { id: 'c4', data: '2026-12-11', horario: '09:00', duracao_minutos: 60, status: 'Confirmado' },
    ];

    // Sobreposição parcial (09:30 - 10:30 com c1 09:00 - 10:00)
    const parcial = detectarConflitoHorario(consultas, {
      data: '2026-12-10',
      horario: '09:30',
      duracao_minutos: 60,
    });
    assert.equal(parcial?.id, 'c1');

    // Sobreposição total (08:30 - 10:30 contém c1 09:00 - 10:00)
    const total = detectarConflitoHorario(consultas, {
      data: '2026-12-10',
      horario: '08:30',
      duracao_minutos: 120,
    });
    assert.equal(total?.id, 'c1');

    // Horário encostado (10:00 - 10:30) não conflita com 09:00 - 10:00 nem com c2 (Cancelado)
    const encostado = detectarConflitoHorario(consultas, {
      data: '2026-12-10',
      horario: '10:00',
      duracao_minutos: 60,
    });
    assert.equal(encostado, null);

    // Cancelado e Faltou não geram conflito
    assert.equal(
      detectarConflitoHorario(consultas, { data: '2026-12-10', horario: '11:15', duracao_minutos: 30 }),
      null
    );

    // Mesmo id em ignoreId é ignorado
    assert.equal(
      detectarConflitoHorario(consultas, {
        data: '2026-12-10',
        horario: '09:00',
        duracao_minutos: 60,
        ignoreId: 'c1',
      }),
      null
    );
  });

  it('agruparConsultasPorDia distribui nos dias da semana e ordena por horário crescente', () => {
    const diasISO = ['2026-12-07', '2026-12-08', '2026-12-09'];
    const consultas = [
      { id: '1', data: '2026-12-07', horario: '14:00' },
      { id: '2', data: '2026-12-07', horario: '08:30' },
      { id: '3', data: '2026-12-09', horario: '10:00' },
      { id: 'fora', data: '2026-12-20', horario: '09:00' },
    ];

    const mapa = agruparConsultasPorDia(consultas, diasISO);
    assert.deepEqual(
      mapa['2026-12-07'].map((c) => c.id),
      ['2', '1']
    );
    assert.deepEqual(mapa['2026-12-08'], []);
    assert.deepEqual(
      mapa['2026-12-09'].map((c) => c.id),
      ['3']
    );
    assert.equal(mapa['2026-12-20'], undefined);
  });
});
