// @vitest-environment node
// Claims of credentials and trust, "licensed", "insured", "de confianza" (TADWS12b): each word of the
// four rules has a line that is refused for it, a proven claim lifts it only word for word, and the
// ordinary words beside them pass.
import { describe, expect, it } from 'vitest';
import { type AdText, checkAdText, type TextFacts, type TextIssue } from '../src/index.ts';
import wordsEn from '../src/rules/words.en.json' with { type: 'json' };
import wordsEs from '../src/rules/words.es.json' with { type: 'json' };

type Language = 'en' | 'es';
interface Change extends Partial<TextFacts> {
  businessName?: string;
}

/** Every issue of a line on Meta, which has the fewest other rules. */
function issues(line: string, language: Language, change: Change = {}): TextIssue[] {
  const { proven = [], brands = [], otherBrands = [], businessName = 'Cedar Lane' } = change;
  const text: AdText = {
    headlines: [],
    longHeadlines: [],
    descriptions: [],
    primaryTexts: [line],
    paths: [],
    businessName,
  };
  const facts: TextFacts = { proven, brands, otherBrands };
  return checkAdText({
    platform: 'meta',
    textKind: 'feed',
    language,
    categories: [],
    text,
    facts,
  }).filter(({ code }) => code !== 'too_few');
}
/** The code and the words of the line of each error. */
const found = (line: string, language: Language, change?: Change): string[] =>
  issues(line, language, change).map(
    ({ code, severity, from, to }) => `${severity} ${code} ${line.slice(from, to)}`,
  );
const CREDENTIAL = 'error superlative_unproven';

const EN_WORD = 'words.en.superlative_unproven.credential.word';
const EN_PHRASE = 'words.en.superlative_unproven.credential.phrase';
const ES_WORD = 'words.es.superlative_unproven.credential.word';
const ES_PHRASE = 'words.es.superlative_unproven.credential.phrase';

/** Per rule: a line with a gap, and the words that are refused in it. A word per entry, by commas. */
const TABLE: Readonly<Record<string, readonly (readonly [line: string, words: string])[]>> = {
  [EN_WORD]: [
    [
      'Ask for our _ crew',
      `licensed, licenced, insured, bonded, certified, certificated, accredited, authorized,
      authorised, vetted, verified, trusted, credentialed, credentialled, background-checked`,
    ],
  ],
  [EN_PHRASE]: [
    [
      'Movers who are _ in Mesa',
      `background checked, bbb rated, city approved, city-approved, county approved,
      county-approved, state approved, state-approved, government approved, government-approved,
      factory approved, factory-approved, factory trained, factory-trained, approved by the city,
      approved by the county, approved by the state, approved by the government,
      officially approved, officially recognized, officially recognised, fully qualified`,
    ],
    ['We run _ sitter we send', 'background checks on every, background checks on all'],
    [
      'We are a _ in Mesa',
      `bbb member, bbb members, member of the bbb, members of the bbb, member of the bar,
      members of the bar, member of the chamber of commerce, members of the chamber of commerce`,
    ],
    ['A _ local growers', 'proud member of, proud members of, endorsed by'],
    [
      'Your _ for boilers',
      `official dealer, official dealers, official partner, official partners,
      official distributor, official distributors`,
    ],
    [
      'Talk to a _ this week',
      `registered nurse, registered nurses, registered dietitian, registered dietitians,
      registered dietician, registered dieticians, registered dental hygienist,
      registered dental hygienists, registered electrician, registered electricians,
      registered contractor, registered contractors, chartered accountant, chartered accountants`,
    ],
    [
      'Work with a _ near you',
      `qualified technician, qualified technicians, qualified electrician, qualified electricians,
      qualified plumber, qualified plumbers, qualified roofer, qualified roofers,
      qualified mechanic, qualified mechanics, qualified contractor, qualified contractors,
      qualified installer, qualified installers, qualified instructor, qualified instructors,
      qualified teacher, qualified teachers, qualified therapist, qualified therapists,
      qualified professional, qualified professionals, qualified team, qualified teams,
      qualified inspector, qualified inspectors, qualified staff, qualified crew, qualified crews,
      qualified trainer, qualified trainers, qualified tutor, qualified tutors, qualified engineer,
      qualified engineers, qualified doctor, qualified doctors, qualified nurse, qualified nurses`,
    ],
    [
      'Ask to see _ first',
      `our license, our licenses, our licence, our licences, our state license,
      our state licenses, our certifications, our accreditation, our accreditations`,
    ],
    [
      'Relax, _ for this work',
      `we have a license, we hold a license, we have a licence, we hold a licence,
      we carry insurance, we have insurance`,
    ],
    [
      'Our movers _ for each trip',
      'carry liability insurance, have liability insurance, full liability insurance',
    ],
  ],
  [ES_WORD]: [
    [
      'Un equipo _ en Laredo',
      `asegurado, acreditado, autorizado, licenciado, afianzado, colegiado, titulado, verificado,
      homologado`,
    ],
    [
      'Una empresa _ en Laredo',
      `asegurada, acreditada, autorizada, licenciada, afianzada, colegiada, titulada, verificada,
      homologada, certificada`,
    ],
    [
      'Pintores _ en Laredo',
      `asegurados, acreditados, autorizados, licenciados, afianzados, colegiados, titulados,
      verificados, homologados`,
    ],
    [
      'Pintoras _ en Laredo',
      `aseguradas, acreditadas, autorizadas, licenciadas, afianzadas, colegiadas, tituladas,
      verificadas, homologadas, certificadas`,
    ],
  ],
  [ES_PHRASE]: [
    [
      'Trabajamos _ en Laredo',
      `con licencia, con licencias, licencia estatal, licencias estatales, licencia y seguro,
      seguro y licencia, licencia y fianza, fianza y seguro, con certificación, con certificaciones,
      con acreditación, con todos los permisos, con seguro de responsabilidad,
      seguro de responsabilidad civil`,
    ],
    [
      'Pregunta: _ para tu obra',
      `tenemos licencia, tenemos seguro, contamos con seguro, personal con seguro,
      empleados con seguro, trabajadores con seguro`,
    ],
    [
      'Conoce _ en la oficina',
      `nuestra licencia, nuestras licencias, nuestras certificaciones, nuestra acreditación`,
    ],
    [
      'Un taller _ en Laredo',
      `de confianza, de toda confianza, de plena confianza, de total confianza, de su confianza,
      de tu confianza`,
    ],
    [
      'Tu _ de estufas',
      `distribuidor oficial, distribuidores oficiales, distribuidora oficial,
      distribuidoras oficiales, socio oficial, socios oficiales, concesionario oficial,
      concesionarios oficiales`,
    ],
    [
      'Un trabajo _ los vecinos',
      'avalado por, avalada por, avalados por, avaladas por, certificado por, certificados por',
    ],
    [
      'Un curso _ de Texas',
      `aprobado por el estado, aprobada por el estado, aprobados por el estado,
      aprobadas por el estado, aprobado por el gobierno, aprobada por el gobierno,
      aprobados por el gobierno, aprobadas por el gobierno, aprobado por la ciudad,
      aprobada por la ciudad, aprobados por la ciudad, aprobadas por la ciudad,
      aprobado por el condado, aprobada por el condado, aprobados por el condado,
      aprobadas por el condado`,
    ],
    [
      'Una escuela, _ desde siempre',
      `reconocido oficialmente, reconocida oficialmente, reconocidos oficialmente,
      reconocidas oficialmente, oficialmente reconocido, oficialmente reconocida,
      oficialmente reconocidos, oficialmente reconocidas`,
    ],
    [
      'Aquí _ para techos',
      `somos certificados, estamos certificados, está certificado, están certificados,
      totalmente certificado, totalmente certificados, debidamente certificado,
      debidamente certificados`,
    ],
    ['Un pintor _ puntual', 'certificado y, certificados y, y certificado, y certificados'],
    [
      'Habla con un _ en Laredo',
      `técnico certificado, técnicos certificados, electricista certificado,
      electricistas certificados, plomero certificado, plomeros certificados, fontanero certificado,
      fontaneros certificados, mecánico certificado, mecánicos certificados,
      contratista certificado, contratistas certificados, instructor certificado,
      instructores certificados, instalador certificado, instaladores certificados,
      inspector certificado, inspectores certificados, entrenador certificado,
      entrenadores certificados, terapeuta certificado, terapeutas certificados,
      especialista certificado, especialistas certificados, taller certificado,
      talleres certificados, centro certificado, centros certificados, profesional certificado,
      profesionales certificados, distribuidor certificado, distribuidores certificados,
      agente certificado, agentes certificados, equipo certificado, equipos certificados,
      médico certificado, médicos certificados, doctor certificado, doctores certificados,
      dentista certificado, dentistas certificados, abogado certificado, abogados certificados,
      contador certificado, contadores certificados, conductor certificado,
      conductores certificados, arbolista certificado, arbolistas certificados, experto certificado,
      expertos certificados, empleado certificado, empleados certificados, trabajador certificado,
      trabajadores certificados, techador certificado, techadores certificados, pintor certificado,
      pintores certificados, albañil certificado, albañiles certificados, jardinero certificado,
      jardineros certificados, cerrajero certificado, cerrajeros certificados,
      carpintero certificado, carpinteros certificados, soldador certificado,
      soldadores certificados, maestro certificado, maestros certificados, profesor certificado,
      profesores certificados, traductor certificado, traductores certificados, notario certificado,
      notarios certificados, enfermero certificado, enfermeros certificados, cuidador certificado,
      cuidadores certificados, masajista certificado, masajistas certificados, servicio certificado,
      servicios certificados, personal certificado`,
    ],
    [
      'Llama a un _ hoy',
      `electricista calificado, electricistas calificados, electricista cualificado,
      electricistas cualificados, plomero calificado, plomeros calificados, plomero cualificado,
      plomeros cualificados, mecánico calificado, mecánicos calificados, mecánico cualificado,
      mecánicos cualificados, contratista calificado, contratistas calificados,
      contratista cualificado, contratistas cualificados, personal calificado, personal cualificado,
      equipo calificado, equipo cualificado, técnico calificado, técnicos calificados,
      técnico cualificado, técnicos cualificados, profesional calificado, profesionales calificados,
      profesional cualificado, profesionales cualificados`,
    ],
    ['Niñeras con _ en casa', 'antecedentes verificados, verificación de antecedentes'],
    [
      'Un _ de Texas',
      `miembro de la barra, miembros de la barra, miembro de la cámara de comercio,
      miembros de la cámara de comercio, orgulloso miembro de, orgullosos miembros de`,
    ],
    [
      'Llama al _ del barrio',
      `electricista matriculado, electricistas matriculados, plomero matriculado,
      plomeros matriculados, gasista matriculado, gasistas matriculados`,
    ],
    [
      'Te visita la _ del barrio',
      `enfermera registrada, enfermeras registradas, enfermero registrado, enfermeros registrados,
      dietista registrada, dietistas registradas, dietista registrado, dietistas registrados`,
    ],
  ],
};

/** Without its acute accents; "ñ" is a letter of its own and stays. */
const withoutAccents = (word: string): string =>
  word
    .normalize('NFD')
    .replace(/\u0301/g, '')
    .normalize('NFC');
/** Every word of the table with its line, with and without its accents. */
const CASES = Object.entries(TABLE).flatMap(([ruleId, groups]) =>
  groups.flatMap(([line, words]) =>
    words.split(/,\s+/).flatMap((word) =>
      [...new Set([word, withoutAccents(word)])].map((written) => ({
        ruleId,
        word: written,
        line: line.replace('_', written),
      })),
    ),
  ),
);
const RULES = [...wordsEn, ...wordsEs].filter(({ id }) => id.includes('.credential.'));

describe('the rules of credentials', () => {
  it('are four, and each word of them is in the table, and no other', () => {
    expect(RULES.map(({ id }) => id).sort()).toEqual(Object.keys(TABLE).sort());
    for (const { id, words } of RULES) {
      const listed = CASES.filter(({ ruleId }) => ruleId === id).map(({ word }) => word);
      expect([...words].sort(), id).toEqual(listed.sort());
    }
  });

  it('are errors for everybody that a proven claim lifts, with the page that says so', () => {
    for (const rule of RULES) {
      expect(rule).toMatchObject({
        platforms: 'all',
        categories: 'all',
        unlessProven: true,
        code: 'superlative_unproven',
        severity: 'error',
        source: { page: 'https://support.google.com/adspolicy/answer/15936666', confirmed: true },
      });
      expect([...rule.languages].sort()).toEqual(['en', 'es']);
    }
  });

  it.each(CASES)('$ruleId refuses "$line"', ({ ruleId, word, line }) => {
    const from = line.indexOf(word);
    // Both languages, since an ad may mix them.
    for (const language of ['en', 'es'] as const) {
      expect(issues(line, language)).toContainEqual({
        code: 'superlative_unproven',
        severity: 'error',
        field: 'primaryTexts',
        index: 0,
        from,
        to: from + word.length,
        ruleId,
        params: { word },
      });
    }
    // Proven as it stands there, the line passes.
    expect(found(line, 'en', { proven: [line] })).toEqual([]);
  });
});

describe('ordinary words beside them', () => {
  it.each([
    'Gift certificates at the desk',
    'License plate frames',
    "Driver's license classes",
    'Get your forklift certification',
    'Car insurance, explained',
    'Dental bonding and whitening',
    'Living trusts and wills',
    'Plans you can trust',
    'We verify each order',
    'Qualified candidates, apply now',
    'Experienced movers in Mesa',
    'Reliable, honest movers',
    'A master electrician on each crew',
    'Bring your license and insurance',
    // Two words that only happen to make one of the list (`notApart` in `small-words.json`).
    'Trust Ed for your roof',
    'Ask our vet Ted about your cat',
    'Class C and license D courses',
  ])('en: "%s" passes', (line) => {
    expect(found(line, 'en')).toEqual([]);
  });

  it.each([
    'Seguro de auto',
    'Un lugar seguro para jugar',
    'Licencia de conducir',
    'Obtén tu licencia',
    'Recibe tu certificado',
    'Asegura tu lugar',
    'Autorización de viaje',
    'Llama con confianza',
    'Estudiantes matriculados',
    'Correo certificado',
    'Casas de renta con fianza',
    'Tu licencia da acceso a la pista',
  ])('es: "%s" passes', (line) => {
    expect(found(line, 'es')).toEqual([]);
  });

  it.each([
    'Asegura dos lugares',
    'Verifica dos veces tu cita',
    'Autoriza dos visitas',
    'Acredita dos cursos',
    'Licencia dos canciones',
  ])('es: "%s" has a number and no credential', (line) => {
    expect(found(line, 'es')).toEqual(['error number_unproven dos']);
  });
});

describe('harmless lines that are refused, since doubt is an error', () => {
  it.each([
    ['en', 'Bonded leather sofas', 'Bonded'],
    ['en', 'Certified pre-owned cars', 'Certified'],
    ['en', 'Get your home insured', 'insured'],
    ['en', 'Self-insured employers', 'insured'],
    ['es', 'Choferes con licencia comercial', 'con licencia'],
    ['es', 'Curso para titulados', 'titulados'],
  ] as const)('%s: "%s" passes only when it is proven or a brand', (language, line, word) => {
    expect(found(line, language)).toEqual([`${CREDENTIAL} ${word}`]);
    expect(found(line, language, { proven: [line] })).toEqual([]);
    expect(found(line, language, { brands: [line] })).toEqual([]);
  });
});

describe('a proven claim or an own brand', () => {
  it.each<[line: string, language: Language, change: Change]>([
    ['Fully licensed and insured crew', 'en', { proven: ['Licensed and insured'] }],
    ['Fully insured movers', 'en', { proven: ['Fully insured'] }],
    ['Certified pre-owned cars', 'en', { proven: ['Certified pre-owned'] }],
    ['Pintores con licencia y seguro', 'es', { proven: ['Con licencia y seguro'] }],
    ['Call Certified Roofing today', 'en', { brands: ['Certified Roofing'] }],
    [
      'Call Certified Roofing today',
      'en',
      { brands: ['Certified Roofing'], businessName: 'Certified Roofing' },
    ],
    ['Call us today', 'en', { businessName: 'Certified Roofing' }],
  ])('allows "%s" (%s, %o)', (line, language, change) => {
    expect(found(line, language, change)).toEqual([]);
  });

  it.each<[line: string, language: Language, change: Change, words: string[]]>([
    // Another order.
    ['Insured and licensed', 'en', { proven: ['Licensed and insured'] }, ['Insured', 'licensed']],
    ['Con seguro y licencia', 'es', { proven: ['Con licencia y seguro'] }, ['seguro y licencia']],
    // A part of the claim, and another writing of it.
    ['Licensed plumbers', 'en', { proven: ['Licensed and insured'] }, ['Licensed']],
    ['Licensed & insured', 'en', { proven: ['Licensed and insured'] }, ['Licensed', 'insured']],
    // One bare word lifts nothing.
    ['Licensed roofers', 'en', { proven: ['Licensed', 'We are insured'] }, ['Licensed']],
    ['We are insured', 'en', { proven: ['Licensed', 'We are insured'] }, ['insured']],
    ['Call Certified today', 'en', { brands: ['Certified'] }, ['Certified']],
    // The name alone is no brand: nobody proved it.
    ['Call Certified Roofing today', 'en', { businessName: 'Certified Roofing' }, ['Certified']],
  ])('does not allow "%s" (%s, %o)', (line, language, change, words) => {
    expect(found(line, language, change)).toEqual(words.map((word) => `${CREDENTIAL} ${word}`));
  });

  it('never allows "guaranteed", which no proof lifts', () => {
    const line = 'Work guaranteed by our crew';
    expect(found(line, 'en', { proven: [line] })).toEqual(['error guarantee guaranteed']);
  });
});

describe('a credential in disguise', () => {
  it.each([
    ['en', 'Lic3nsed roofers', 'Lic3nsed', EN_WORD],
    ['es', 'Un taller a s e g u r a d o', 'a s e g u r a d o', ES_WORD],
  ] as const)('%s: "%s" is refused', (language, line, word, ruleId) => {
    expect(issues(line, language)).toContainEqual(
      expect.objectContaining({ code: 'superlative_unproven', ruleId, params: { word } }),
    );
  });
});
