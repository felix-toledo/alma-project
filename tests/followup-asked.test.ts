import { describe, expect, it } from 'vitest'
import { plainlyAsks } from '../src/shared/followup/asked'

describe('the person plainly asked to be told or to have something watched (spec 035 AC-10.5)', () => {
  it.each([
    'avisame cuando conteste Juan',
    'Avisame si llega algo',
    'fijate si hay entradas para el sábado',
    'seguí el precio de las zapatillas',
    'Avisáme cuando llegue',
    'cuando conteste me decís',
    'tell me when she replies',
    'Please let me know if the price drops',
    'keep an eye on the tickets',
    'watch for a reply from Anna.'
  ])('AC-10.5 (035) asks: %s', (text) => expect(plainlyAsks(text)).toBe(true))

  it.each([
    'mandale un mail a Juan',
    '¿qué hora es?',
    'gracias',
    'escribime un resumen del documento',
    'I let the dog out and watched TV',
    'I followed the steps',
    'segui los pasos y no anduvo',
    'avisaron que llueve',
    '',
    '   '
  ])('AC-10.5 (035) does not ask: %j', (text) => expect(plainlyAsks(text)).toBe(false))

  it('AC-10.5 (035) a missing message does not ask', () => expect(plainlyAsks(undefined)).toBe(false))
})
