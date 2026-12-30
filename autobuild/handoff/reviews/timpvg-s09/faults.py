import subprocess, sys, re, json, time
WT='/tmp/claude-0/s/270679771557/scratchpad/wt-timpvg'
S='packages/server/src/'
T='packages/server/test/'
CALL=T+'connectors/call.test.ts'
LEAK=T+'connectors/leak.test.ts'
HARD=T+'intake/sources/google-harden.test.ts'
SHEETS=T+'intake/sources/google-sheets.test.ts'
CONT=T+'intake/sources/google-contacts.test.ts'
CELLS=T+'intake/sources/google-sheets-cells.test.ts'
GCON=T+'intake/sources/google-connectors.test.ts'
F=[
 # id, file, old, new, tests, what
 ('F01', S+'connectors/call.ts', "atOnce() ?? atOnce() ?? atOnce() ?? texts.map(clean)", "atOnce() ?? atOnce() ?? atOnce() ?? texts", [CALL], 'fallback text-by-text does not clean'),
 ('F02', S+'connectors/call.ts', "return joined.length === Math.max(1, texts.length) ? joined : undefined;", "return joined;", [CALL], 'a cut mark is accepted (texts shift)'),
 ('F03', S+'connectors/call.ts', "[clean(key), cleanJson(item, clean, number)]", "[key, cleanJson(item, clean, number)]", [CALL], 'object keys not cleaned'),
 ('F04', S+'connectors/call.ts', "const output = cleanData(answer, clean) as Record<string, Json>;", "const output = answer as Record<string, Json>;", [CALL, HARD], 'what an operation read is not cleaned again'),
 ('F05', S+'connectors/call.ts', "if (OAUTH_KEPT_NAMES.includes(name)) kept.push(value);", "if (OAUTH_KEPT_NAMES.includes(name)) continue;", [CALL, HARD, LEAK], 'refresh token no longer cleaned from answers'),
 ('F05b', S+'connectors/call.ts', "if (OAUTH_KEPT_NAMES.includes(name)) kept.push(value);", "if (OAUTH_KEPT_NAMES.includes(name)) continue;", [T+'connectors/oauth-refresh.test.ts', T+'connectors/body-option.test.ts', GCON, T+'intake/sources/google-sheets-connector.test.ts', T+'intake/sources/google-contacts-connector.test.ts', T+'isolation/oauth.test.ts', T+'connectors/oauth.test.ts'], 'refresh token no longer cleaned from answers (wider set of files)'),
 ('F06', S+'connectors/call.ts', "() => randomInt(0xe000, 0xf900)", "(_, i) => 0xe000 + i + 0 * randomInt(0xe000, 0xf900)", [CALL], 'the mark is the same for every call (foreseeable)'),
 ('F07', S+'connectors/call.ts', "const detail = cleanData(read, clean, { numbers: true }) as JsonObject;", "const detail = read as JsonObject;", [CALL, HARD], 'error detail not cleaned'),
 ('F08', S+'connectors/call.ts', "const cleaned = atOnce() ?? atOnce() ?? atOnce() ?? texts.map(clean);", "const cleaned = atOnce() ?? texts.map(clean);", [CALL], 'only one mark is tried before text by text (the S09 change itself)'),
 ('F09', S+'connectors/types/google.ts', "`'${tab.replaceAll(\"'\", \"''\")}'!A${from}:${columnLetters(columns)}${to}`", "`'${tab}'!A${from}:${columnLetters(columns)}${to}`", [HARD], 'quote in a tab name not doubled in the range'),
 ('F10', S+'connectors/types/google.ts', "if (typeof id !== 'string' || !SPREADSHEET.test(id)) {", "if (typeof id !== 'string') {", [HARD, GCON], 'spreadsheet id goes into the path unchecked'),
 ('F11', S+'intake/sources/google_sheets.ts', "hashOf([id, tab.id, tab.title, timeZone]);", "hashOf([tab.title, timeZone]);", [HARD], 'cursor of a copy taken for the original (S09 change undone)'),
 ('F12', S+'connectors/types/google.ts', "if (typeof value !== 'string' || !TOKEN.test(value)) return refuse(`invalid_${name}`, name);", "if (typeof value !== 'string') return refuse(`invalid_${name}`, name);", [HARD, GCON], 'page token sent unchecked (placeholder braces)'),
 ('F13', S+'intake/sources/google_contacts.ts', "const made = onceEach(people ? peopleIn(rows, q.fields) : groupRowsIn(rows));", "const made = people ? peopleIn(rows, q.fields) : groupRowsIn(rows);", [HARD], 'an id twice on a page is handed on twice'),
 ('F14', S+'intake/sources/google_sheets.ts', "if (page.rows < Math.max(to, from.r ?? 0)) return failed(used ? 'cursor_expired' : 'bad_answer');", "", [HARD], 'a row count below the rows asked ends the read silently'),
 ('F15', S+'intake/sources/google_sheets.ts', "if (![undefined, null, true, false].includes(metadata.deleted as boolean)) odd();", "", [HARD], 'placeholder'),
 ('F16', S+'intake/sources/google_sheets.ts', "} else notices.add('rows_added', page.rows - r);", "}", [HARD, SHEETS], 'rows added during a read are not said'),
 ('F17', S+'intake/sources/google-sheets-cells.ts', "return digits.startsWith('0') || (plus && digits.length >= 7) ? shown : null;", "return shown.length <= 1000 && (digits.startsWith('0') || (plus && digits.length >= 7)) ? shown : null;", [HARD, CELLS], 'leading zeros dropped silently over 1,000 chars (review repair undone)'),
 ('F18', S+'intake/sources/google_sheets.ts', "const zone = knownZone(given);", "const zone = given;", [HARD], 'made-up time zones fill the process-wide cache'),
 ('F19', S+'intake/sources/google_sheets.ts', "const alike = listed.ok && listed.value !== null && !idsDiffer(listed.value.tabs);", "const alike = false && listed.ok && listed.value !== null && !idsDiffer(listed.value.tabs);", [HARD], 'two tabs with one id accepted when rows are read'),
 ('F20', S+'intake/sources/google_sheets.ts', "if (rowHash(before.rows[0], saved) !== place.w) return gone;", "", [HARD, SHEETS], 'last row handed on is not compared on a later page'),
 ('F21', S+'intake/sources/google_sheets.ts', "const lost = made.currency !== undefined && field.type !== 'money';", "const lost = false;", [HARD, SHEETS, CELLS], 'a currency without a column of its own is lost without a notice'),
 ('F22', S+'intake/sources/google_contacts.ts', "if (value.empty === true && pageToken !== null) return failed('bad_answer');", "", [HARD, CONT], 'an empty 204 in the middle of a read ends it as complete'),
 ('F23', S+'intake/sources/google_sheets.ts', "if (page.rows < r) return gone;", "", [HARD, SHEETS], 'a tab that shrank on a later page is read on'),
 ('F24', S+'intake/sources/google-sheets-cells.ts', "if (format.length > FORMAT_CHARS || text.length > FORMAT_CHARS) return null;", "", [HARD], 'currency searched in a pattern of any length (time bound)'),
 ('F25', S+'intake/sources/google_contacts.ts', "if (![undefined, null, true, false].includes(metadata.deleted as boolean)) odd();", "", [HARD, CONT], 'a `deleted` that is no boolean is read as a present person'),
 ('F26', S+'intake/sources/google_sheets.ts', "const s = filled > 0 && { s: filled };\n    return { search: { v: 1, a: a + k, k, o: kept, ...s, r: answer.rows } };", "const s = filled > 0 && { s: filled };\n    return { search: { v: 1, a: a + k, k, o: kept, ...s } };", [HARD], 'header search forgets the row count (S09 change undone in part)'),
 ('G02', S+'intake/sources/google_sheets.ts', "if (sheet.tabs.length === 0 || !idsDiffer(sheet.tabs)) return failed('bad_answer');", "if (!idsDiffer(sheet.tabs)) return failed('bad_answer');", [HARD], 'a spreadsheet without a tab gives nothing and says nothing'),
 ('G04', S+'intake/sources/google-sheets-cells.ts', "return /^[+-]/.test(known) ? `GMT${known}` : known;", "return known;", [HARD, CELLS], 'offset zones (+hh:mm) fill the process-wide cache'),
 ('G05', S+'intake/sources/google_contacts.ts', "notices: [...made.notices, { code: 'row_repeated', count }],", "notices: made.notices,", [HARD], 'a repeated id is dropped without a notice'),
 ('G06', S+'intake/sources/google_sheets.ts', ": { search: { v: 1, a: kept, k, o: kept, r: answer.rows } satisfies SearchPlace };", ": { search: { v: 1, a: kept, k, o: kept } satisfies SearchPlace };", [HARD, SHEETS], 'the re-ask of a kept header row forgets the row count'),
 ('G09', S+'connectors/call.ts', "for (const [name, value] of Object.entries(res.headers)) headers[name] = clean(value);", "for (const [name, value] of Object.entries(res.headers)) headers[name] = value;", [CALL, LEAK, T+'connectors/body-option.test.ts'], 'named values not cleaned from answer headers'),
 ('G10', S+'connectors/call.ts', "const detail = errorDetail(op, res, cleanWith(sentSecrets(req, secrets)));", "const detail = errorDetail(op, res, clean);", [CALL, LEAK, T+'connectors/body-option.test.ts', HARD], 'error detail: the sent token decoded from escapes is not cleaned'),
 ('G11', S+'intake/sources/google_contacts.ts', "const last = new Map(made.ids.map((id, i) => [id, i]));", "const last = new Map<string, number>(); made.ids.forEach((id, i) => { if (!last.has(id)) last.set(id, i); });", [HARD], 'of a repeated id the first row stays, not the later'),
 ('G09b', S+'connectors/call.ts', "for (const [name, value] of Object.entries(res.headers)) headers[name] = clean(value);", "for (const [name, value] of Object.entries(res.headers)) headers[name] = value;", [T+'connectors/http.test.ts', T+'connectors/whatsapp-cloud.test.ts', T+'connectors/meta-messaging.test.ts', T+'connectors/oauth-refresh.test.ts', T+'connectors/oauth.test.ts', T+'connectors/slack.test.ts', T+'connectors/uses.test.ts'], 'named values not cleaned from answer headers (wider set)'),
]
want=sys.argv[1:]
res=[]
for fid,file,old,new,tests,what in F:
    if want and fid not in want: continue
    if what=='placeholder': continue
    p=WT+'/'+file
    src=open(p).read()
    if src.count(old)!=1:
        print(fid,'PATTERN COUNT',src.count(old)); res.append((fid,what,'not planted')); continue
    open(p,'w').write(src.replace(old,new))
    t0=time.time()
    r=subprocess.run(['pnpm','exec','vitest','run',*tests],cwd=WT,capture_output=True,text=True)
    out=r.stdout+r.stderr
    subprocess.run(['git','checkout','--',file],cwd=WT,check=True)
    files=re.findall(r'Test Files\s+(.*)',out)
    tests_l=re.findall(r'^\s+Tests\s+(.*)',out,re.M)
    failed=re.findall(r'^\s*(?:×|FAIL)\s+(.*)',out,re.M)
    names=sorted(set(re.sub(r'\s+\d+ms$','',f)[:150] for f in failed))[:6]
    red = r.returncode!=0
    print(json.dumps({'id':fid,'what':what,'red':red,'files':files,'tests':tests_l,'secs':round(time.time()-t0),'failed':names}),flush=True)
st=subprocess.run(['git','status','--short'],cwd=WT,capture_output=True,text=True).stdout
print('STATUS',st)
