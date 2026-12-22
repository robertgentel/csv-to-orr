// Read one printed cell. Each parser returns undefined for an empty cell, a
// value, or throws with the reason. Nothing here guesses between two readings.
const fail = message => { throw Error(message); };
const blank = text => /^[\s\-–—.]*$/.test(text) || /^n\/?a$/i.test(text);

const statusWords = {
  finished:["finished","finish","fin","classified","ok","running","im ziel"],
  dnf:["dnf","did not finish","ret","retired","abandon","abandoned","abd","ab","out","aufgabe","ausfall","ausgefallen","abandono","ritirato","rit","uitgevallen","リタイア"],
  dns:["dns","did not start","no show","np","non partant","nicht gestartet","no salió","non partito","niet gestart"],
  dq:["dq","dsq","disq","disqualified","disqualifiziert","disqualifié","descalificado","squalificato","desclassificado","gediskwalificeerd","失格"],
  nc:["nc","not classified","non classé","no clasificado","non classificato"]
};
// No ORR status means exactly this. The nearest one is used, with a warning.
const nearWords = {nc:["dnq","did not qualify","wd","w/d","withdrawn","withdrew","excluded","exc"]};
const statuses = new Map(), near = new Map();
for (const [map,words] of [[statuses,statusWords],[near,nearWords]])
  for (const [code,list] of Object.entries(words)) for (const word of list) map.set(word,code);

export function readStatus(text) {
  const key = text.trim().toLowerCase().replace(/\.$/,"");
  if (statuses.has(key)) return {status:statuses.get(key)};
  if (near.has(key)) return {status:near.get(key),printed:text.trim()};
}

export function readPlace(text) {
  if (blank(text)) return;
  const place = /^(?:p|t|=|t-)?\s*(\d+)(?:[.,]0+)?\s*(?:st|nd|rd|th|er|re|e|eme|ème|º|ª|°|\.|=|t|位|着)?$/i.exec(text.trim());
  if (!place) return readStatus(text) ?? fail("Not a place");
  const position = Number(place[1]);
  if (!Number.isSafeInteger(position) || position < 1) fail("Places start at 1");
  return {position};
}

export function readNumber(text, decimal = ".") {
  if (blank(text)) return;
  let plain = text.trim().replace(/[\u00a0\u202f ]/g,"").replace(/−/g,"-");
  const group = decimal === "," ? "." : ",";
  const grouped = new RegExp("^-?\\d{1,3}(?:\\" + group + "\\d{3})+(?:\\" + decimal + "\\d+)?$");
  if (grouped.test(plain)) plain = plain.replaceAll(group,"");
  plain = plain.replace(decimal,".");
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(plain)) fail("Not a number");
  const value = Number(plain);
  // Refuse digits a JavaScript number would silently round away.
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER || plain.replace(/^-?0*\.?0*|\./g,"").replace(/0+$/,"").length > 15) fail("Too many digits");
  return value;
}

export function readCount(text, decimal) {
  const value = readNumber(text,decimal);
  if (value !== undefined && (!Number.isInteger(value) || value < 0)) fail("Not a whole number");
  return value;
}

const lapsDown = /^[+\-−]?\s*(\d+)\s*(?:l|lap|laps|rd|rde|runde|runden|tour|tours|vuelta|vueltas|giro|giri|volta|voltas|ronde|ronden|周)\.?$/i;
const clock = /^(?:(\d+)\s*[:h]\s*)?(?:(\d+)\s*(?:[:m'′’]|min)\s*)?(\d+)(?:\s*[.,"″”]\s*(\d+))?\s*(?:s|sec|["″”])?$/i;

// A bare "9 laps" is a count. A sign means laps behind the winner.
export function readLaps(text, decimal) {
  const words = lapsDown.exec(text.trim());
  if (!words) return {laps:readCount(text,decimal)};
  return /^[+\-−]/.test(text.trim()) ? {down:Number(words[1])} : {laps:Number(words[1]),worded:true};
}

// {seconds}, {gap} behind the leader, {down} laps, {laps,seconds} or {status}.
export function readTime(text, decimal = ".") {
  if (blank(text)) return;
  let plain = text.trim();
  const status = readStatus(plain);
  if (status) return status;
  const down = lapsDown.exec(plain);
  if (down) return {down:Number(down[1])};
  const both = /^(\d+)\s*\/\s*(.+)$/.exec(plain);
  if (both) return {laps:Number(both[1]),seconds:readTime(both[2],decimal)?.seconds ?? fail("Not a time")};
  const gap = /^\+/.test(plain);
  if (gap) plain = plain.slice(1).trim();
  const parts = clock.exec(plain) ?? fail("Not a time");
  let [,hours,minutes,seconds,fraction] = parts;
  if (hours !== undefined && minutes === undefined) {
    // "1:23.4" matched as hours and seconds. Two parts are minutes and seconds.
    if (/h/i.test(plain)) minutes = "0";
    else [hours,minutes] = [undefined,hours];
  }
  if ((minutes !== undefined && Number(seconds) > 59) || (hours !== undefined && Number(minutes) > 59)) fail("Not a time");
  const whole = Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds);
  const value = Number(whole + (fraction ? "." + fraction : ""));
  if (!Number.isFinite(value) || value > 1e9 || (fraction ?? "").length > 9) fail("Not a time");
  return gap ? {gap:value} : {seconds:value};
}

const monthNames = ["jan ene gen","feb fev fév","mar mär mrz maa","apr avr abr","may mai mag mei maj","jun jui giu","jul lug","aug aou aoû ago","sep set","oct okt ott out","nov","dec dez déc dic"];
const months = new Map(monthNames.flatMap((names,i) => names.split(" ").map(name => [name,i + 1])));
function monthOf(word) {
  const key = word.toLowerCase().replace(/\.$/,"");
  if (/^juil/.test(key)) return 7;
  if (/^juin/.test(key)) return 6;
  return months.get(key.slice(0,3));
}

// {date} or {unclear:true} when day and month could be either way round.
export function readDate(text, order) {
  if (blank(text)) return;
  const plain = text.trim().replace(/[T\s]+\d{1,2}:\d{2}.*$/,"").replace(/^[^\d\s]+day,?\s+/i,"");
  let year, month, day, match;
  if ((match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(plain))) [,year,month,day] = match;
  else if ((match = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(plain))) {
    const [,a,mark,b,y] = match;
    year = y.length === 2 ? (Number(y) > 60 ? "19" : "20") + y : y;
    const dayFirst = mark === "." || Number(a) > 12 ? true : Number(b) > 12 ? false : a === b ? true : order === "dmy" ? true : order === "mdy" ? false : undefined;
    if (dayFirst === undefined) return {unclear:true};
    [day,month] = dayFirst ? [a,b] : [b,a];
  } else if ((match = /^(\d{1,2})(?:st|nd|rd|th|er|\.)?\s+(?:de\s+)?([\p{L}]+)\.?,?\s+(?:de\s+)?(\d{4})$/iu.exec(plain))) [day,month,year] = [match[1],monthOf(match[2]),match[3]];
  else if ((match = /^([\p{L}]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/iu.exec(plain))) [month,day,year] = [monthOf(match[1]),match[2],match[3]];
  else fail("Not a date");
  const date = [year,String(month).padStart(2,"0"),String(day).padStart(2,"0")].join("-");
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) fail("Not a real date");
  return {date};
}
