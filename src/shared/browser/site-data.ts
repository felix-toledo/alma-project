// BR-4: the shipped hosts and keywords of the banking, health and mail categories (spec 036). Data only, one file; a test per entry kind.
// Best effort: they cannot cover every bank or clinic. An entry matches the host and its subdomains, never the parent domain.
export type SiteCategory = 'bank' | 'health' | 'mail'

export const SHIPPED_HOSTS: Record<SiteCategory, string[]> = {
  bank: [
    'chase.com',
    'bankofamerica.com',
    'wellsfargo.com',
    'citi.com',
    'citibank.com',
    'capitalone.com',
    'hsbc.com',
    'barclays.co.uk',
    'lloydsbank.com',
    'santander.com',
    'bbva.com',
    'bbva.es',
    'caixabank.es',
    'ing.com',
    'revolut.com',
    'paypal.com',
    'wise.com',
    'itau.com.py',
    'bancontinental.com.py',
    'familiar.com.py',
    'visionbanco.com.py',
    'basa.com.py',
    'ueno.com.py',
    'bancogalicia.com.ar',
    'santander.com.ar'
  ],
  health: ['mychart.com', 'kp.org', 'kaiserpermanente.org', 'doctolib.fr', 'doctolib.de', 'zocdoc.com', 'teladoc.com', 'sanitas.es', 'ips.gov.py', 'mspbs.gov.py'],
  mail: [
    'gmail.com',
    'mail.google.com',
    'outlook.com',
    'outlook.live.com',
    'outlook.office.com',
    'outlook.office365.com',
    'hotmail.com',
    'live.com',
    'mail.yahoo.com',
    'mail.aol.com',
    'proton.me',
    'protonmail.com',
    'mail.proton.me',
    'mail.icloud.com',
    'mail.zoho.com',
    'fastmail.com',
    'gmx.com',
    'gmx.net',
    'web.de',
    'mail.ru',
    'mail.yandex.com',
    'tuta.com',
    'mail.tutanota.com'
  ]
}

// A keyword ending in a dot must start a label (`mail.example.com`, not `gmail.com`); any other is a plain substring of the host.
export const KEYWORDS: Record<SiteCategory, string[]> = {
  bank: ['bank', 'banco', 'banca'],
  health: ['salud', 'health', 'clinic', 'clinica', 'patient', 'paciente', 'hospital'],
  mail: ['webmail', 'mail.']
}
