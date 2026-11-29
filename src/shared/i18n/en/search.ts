export const search = {
  'settings.search.title': 'Web search',
  'settings.search.about': 'Alma searches with your key first (Tavily, Exa or Brave) and, if it fails, moves to the next option until the keyless engines.',
  'settings.search.provider': 'Service',
  'settings.search.getKey': 'Get a key',
  'settings.search.test': 'Test',
  'settings.search.test.ok': 'The key works.',
  'settings.search.test.rejected': 'The service rejected the key.',
  'settings.search.test.quota': 'The key is valid but has no quota right now.',
  'settings.search.test.offline': 'Could not connect.',
  'settings.search.test.error': 'The service returned an error.',
  'settings.search.keyRejected': 'Your {provider} key was rejected: search uses the next option until you replace it or test it again.',
  'settings.search.native': "Use the model provider's own search",
  'settings.search.nativeHint': 'It is paid ({price}). It uses your Anthropic key.',
  'settings.search.cap': 'Monthly cap (USD)',
  'settings.search.capInvalid': 'Enter an amount above zero.'
} as const
