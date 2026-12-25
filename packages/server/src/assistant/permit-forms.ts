// The sentences that allow a save without a question: every form of every language, and nowhere
// else (docs/design/part-46.md D6). `./permit.ts` reads a message as exactly one of them, from its
// first word to its last; a message that is none is asked, and so is one in a language that has no
// forms here. Being asked costs one tap, so a sentence whose meaning can be doubted has no form:
// none has a word for "not", "if", "by", "from", "more" or a time, none is a question, a report or
// two orders, and none says "as ... of", where nobody knows which of two records is changed.
//
// How a form is written: `(a|b c)` is one of these, `[a|b]` is one of these or nothing. The places:
//   {type} {field}      a name of the schema, also in the shapes `ends` and `article` give it
//   {record}            the name of a record
//   {record's} {type's} the same with an ending that says whose (`owns`)
//   {this}              a word for the open record; {this:a,b} only these
//   {type:bare}         a name of the schema without an ending
//   {value}             the value of the field the form names
//   {option}            the name of an option; its field is the only one of the type that has it
//   {name}              what a new record is called, always in quotation marks
// The field belongs to the record named beside it: "the parent of Acme" is a field of Acme.

export interface LanguageForms {
  /** What may stand before the order, with or without a comma. */
  please: readonly string[];
  this: readonly string[];
  /** What a name of a type or field may end with (`affär`, `affären`). */
  ends: readonly string[];
  /** What a name of a type or field may begin with or lack (`صفقة`, `الصفقة`). */
  article?: string;
  /** Names of types and fields are written with a capital in a plain sentence ("Auftrag"). */
  nouns?: true;
  /** What says whose behind a name. */
  owns: readonly string[];
  update: readonly string[];
  create: readonly string[];
  /** Everyday words, with a capital or not: a name that holds one needs quotation marks. */
  everyday: string;
}

export const PERMIT_FORMS: Readonly<Record<string, LanguageForms>> = {
  en: {
    please: ['please'],
    this: ['this'],
    ends: [''],
    owns: ["'s", '’s'],
    update: [
      '(set|change|update) [the] {field} of [the] [{type}] {record} to {value}',
      '(set|change|update) [the] {field} of {this} [{type}] to {value}',
      '(set|change|update) [the] [{type}] {record} {field} to {value}',
      '(set|change|update) [the] [{type}] {record’s} {field} to {value}',
      '(set|change|update) {this} {type’s} {field} to {value}',
      '(set|move) [the] [{type}] {record} to {option}',
      '(set|move) {this} [{type}] to {option}',
      'mark [the] [{type}] {record} as {option}',
      'mark {this} [{type}] as {option}',
    ],
    create: ['(create|add) [a|an] [new] {type} [called|named] {name}'],
    everyday:
      'new,old,open,closed,next,last,first,other,same,both,all,any,every,each,some,none,everything,everyone,nothing,no,not,never,only,if,when,unless,until,today,tomorrow,yesterday,now,later,soon,again,and,or,but,from,by,with,for,in,on,at,it,that,these,those,my,your,our,his,her,their,me,you,us,them,he,she,they,who,what,more,less,thanks',
  },
  sv: {
    please: [],
    this: ['den här', 'det här', 'denna', 'detta'],
    ends: ['', 'en', 'n', 'et', 't'],
    owns: ['s'],
    update: [
      '(sätt|ändra|byt|uppdatera) {field} (på|för) [{type}] {record} till {value}',
      '(sätt|ändra|byt|uppdatera) {field} (på|för) {this} {type} till {value}',
      '(sätt|ändra|byt|uppdatera) [{type}] {record’s} {field} till {value}',
      '(sätt|ändra|byt|uppdatera) {this} {type’s} {field} till {value}',
      '(sätt|flytta) [{type}] {record} till {option}',
      '(sätt|flytta) {this} {type} till {option}',
      'markera [{type}] {record} som {option}',
      'markera {this} {type} som {option}',
    ],
    create: ['(skapa|lägg till) [en|ett] [ny|nytt] {type} [som heter|med namnet] {name}'],
    everyday:
      'nya,gammal,gammalt,gamla,öppen,öppet,öppna,stängd,nästa,sista,första,andra,annan,samma,båda,alla,varje,någon,ingen,inget,inte,ej,aldrig,bara,om,när,innan,tills,idag,imorgon,igår,nu,sedan,snart,igen,och,eller,men,från,av,med,i,den,det,dem,min,mitt,din,ditt,vår,vårt,jag,du,vi,han,hon,de,vem,vad,mer,mindre,tack',
  },
  de: {
    please: ['bitte'],
    // Not "diese" and "dieser": they are the plural too ("diese Unternehmen"), and nobody knows
    // here which one a word is. For the same reason the type has no ending where it could be one.
    this: ['diesen', 'dieses', 'diesem'],
    ends: ['', 's', 'es'],
    nouns: true,
    owns: ['s'],
    update: [
      '(setze|setz|ändere) [den|die|das] {field} (von|für) [den|die|das|dem|der] [{type}] {record} auf {value}',
      '(setze|setz|ändere) [den|die|das] {field} (vom|des|der) {type} {record} auf {value}',
      '(setze|setz|ändere) [den|die|das] {field} {this:dieses} {type} auf {value}',
      '(setze|setz|ändere) [den|die|das] {field} von {this:diesem} {type:bare} auf {value}',
      '(setze|setz|ändere) [den|die|das] {field} für {this:diesen,dieses} {type:bare} auf {value}',
      '(setze|setz|ändere) {record’s} {field} auf {value}',
      '(setze|setz) [den|die|das] [{type}] {record} auf {option}',
      '(setze|setz) {this:diesen,dieses} {type:bare} auf {option}',
      'markiere [den|die|das] [{type}] {record} als {option}',
      'markiere {this:diesen,dieses} {type:bare} als {option}',
    ],
    create: [
      '(erstelle|erstell) [einen|eine|ein] [neuen|neue|neues] {type} [namens|mit dem Namen] {name}',
      'lege [einen|eine|ein] [neuen|neue|neues] {type} [namens|mit dem Namen] {name} an',
    ],
    everyday:
      'neu,neuer,alt,alte,alten,altes,offen,offene,offenen,geschlossen,nächste,nächsten,letzte,letzten,erste,ersten,andere,anderen,beide,alle,jede,jeden,kein,keine,keinen,nicht,nie,niemals,nur,wenn,falls,bevor,bis,heute,morgen,gestern,jetzt,später,bald,wieder,und,oder,aber,um,in,im,mit,zu,zum,zur,es,mein,meine,dein,deine,unser,unsere,ich,du,wir,er,sie,ihr,wer,was,mehr,weniger,danke',
  },
  ar: {
    please: ['من فضلك', 'رجاءً'],
    this: ['هذا', 'هذه'],
    ends: [''],
    article: 'ال',
    owns: [],
    update: [
      '(اضبط|اجعل|غيّر) {field} في [{type}] {record} (على|إلى) {value}',
      '(اضبط|اجعل|غيّر) {field} في {this} {type} (على|إلى) {value}',
      '(اضبط|اجعل|غيّر) {field} {type} {record} (على|إلى) {value}',
      'اجعل [{type}] {record} {option}',
      'اجعل {this} {type} {option}',
    ],
    create: ['(أنشئ|أضف) {type} [جديد|جديدة] [باسم|اسمها|اسمه] {name}'],
    // A script without capitals: every name in it needs quotation marks anyway.
    everyday: 'لا',
  },
};
