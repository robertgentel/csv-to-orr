// What a column can hold, and the headings that usually mean it. Each list
// starts with the label to show, then English, German, French, Spanish,
// Italian, Portuguese, Dutch and Japanese headings.
export const fields = {
  event:{label:"Race ID",names:["Event ID","Round","Race","Event","Rennen","Course","Carrera","Gara","Corrida","Wedstrijd","レース"]},
  title:{label:"Race name",names:["Event name","Meeting"]},
  date:{label:"Date",names:["Race date","Event date","Day","Datum","Fecha","Data","日付","開催日"]},
  group:{label:"Class",names:["Category","Division","Car class","Age group","AG","AK","Klasse","Kategorie","Altersklasse","Catégorie","Classe","Clase","Categoría","Categoria","クラス"]},
  heat:{label:"Heat",names:["Heat name","Session","Group","Lauf","Vorlauf","Manche","Série","Manga","Batteria","Bateria","ヒート"]},
  ref:{label:"Racer ID",names:["Pilot ID","Driver ID","Rider ID","Athlete ID","Ref","Competitor ID","Cust ID","Database Id","Member ID"]},
  number:{label:"Number",names:["No","Nr","#","Bib","Car","Car no","Car number","Car #","Kart","Kart no","Race number","Start number","Startnummer","Stnr","St.-Nr.","Stno","Dossard","Numéro","N°","Dorsal","Número","Numero","Pettorale","Rugnummer","ゼッケン","車番"]},
  name:{label:"Name",names:["Racer","Driver","Pilot","Rider","Runner","Athlete","Competitor","Full name","Driver name","Nom","Familienname","Fahrer","Fahrerin","Teilnehmer","Nom complet","Pilote","Coureur","Nombre","Piloto","Corredor","Nome","Pilota","Atleta","Naam","Rijder","Renner","名前","氏名","選手","選手名","ドライバー"]},
  firstName:{label:"First name",names:["Firstname","Given name","Forename","Vorname","Prénom","Nombre de pila","Nome próprio","Voornaam","名"]},
  lastName:{label:"Last name",names:["Lastname","Surname","Family name","Nachname","Nom de famille","Apellido","Apellidos","Cognome","Sobrenome","Apelido","Achternaam","姓"]},
  callsign:{label:"Callsign",names:["Alias","Handle","Nickname","Gamertag"]},
  team:{label:"Team",names:["Team name","Crew","Mannschaft","Équipe","Equipo","Squadra","Equipe","Ploeg","チーム"]},
  members:{label:"Team members",names:["Members","Drivers","Riders","Mitglieder","Fahrer/innen","Membres","Miembros","Membri","Membros","Leden"]},
  position:{label:"Place",names:["Position","Pos","Finish","Rank","Rk","Result","Fin Pos","Overall","Overall place","Overall pos","Overall position","Platz","Rang","Classement","Puesto","Posición","Lugar","Posizione","Classifica","Posição","Colocação","Positie","Plaats","順位","着順"]},
  classPosition:{label:"Class place",names:["Class pos","Class position","Class rank","Position in class","PIC","Division place","Category place","Platz AK","AK Platz","Klassenplatz","Place catégorie","順位(クラス)"]},
  start:{label:"Starting place",names:["Start","Start pos","Start position","Grid","Grid pos","Startplatz","Startposition","Départ","Salida","Partenza","Largada","グリッド"]},
  status:{label:"Status",names:["Outcome","Out","Classifier","Statut","Estado","Stato","状態"]},
  laps:{label:"Laps",names:["Lap count","Laps completed","Laps comp","Total laps","Laps total","Runden","Tours","Vueltas","Giri","Voltas","Ronden","周回","周回数","ラップ数"]},
  seconds:{label:"Total time",names:["Total seconds","Total time (s)","Time (s)","Time","Total","Total Tm","Race time","Elapsed","Elapsed time","Finish time","Net time","Chip time","Seconds","Laps/Time","Zeit","Gesamtzeit","Fahrzeit","Laufzeit","Temps","Temps total","Tiempo","Tiempo total","Tempo","Tempo totale","Tempo total","Tijd","Totaaltijd","タイム","合計タイム"]},
  gap:{label:"Gap",names:["Gap","Diff","Difference","Interval","Behind","Rückstand","Abstand","Écart","Diferencia","Distacco","Diferença","Verschil","差"]},
  bestLap:{label:"Best lap",names:["Best","Best Tm","Best time","Best lap time","Fast lap","Fastest","Fastest lap","Fastest lap time","Beste Runde","Schnellste Runde","Bestzeit","Meilleur tour","Mejor vuelta","Miglior giro","Giro veloce","Melhor volta","Snelste ronde","Beste ronde","ベストラップ"]},
  points:{label:"Points",names:["Score","Pts","Punkte","Puntos","Punti","Pontos","Punten","ポイント"]},
  lapNumber:{label:"Lap number",names:["Lap","Lap no","Lap #","Runde","Tour","Vuelta","Giro","Volta","Ronde","周"]},
  lapTime:{label:"Lap time",names:["Laptime","Lap Tm","Rundenzeit","Temps au tour","Tiempo de vuelta","Tempo sul giro","Tempo giro","Tempo de volta","Rondetijd","ラップタイム"]}
};

// Compare letters and digits of any script, without case, accents or spacing.
// "#" alone is a common heading for a car number.
export function headingKey(text) {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
  return plain.replace(/[^\p{L}\p{N}#]/gu,"").replace(/(?<=.)#/g,"no");
}

const lookup = new Map();
for (const [field,{label,names}] of Object.entries(fields))
  for (const name of [label,...names]) if (!lookup.has(headingKey(name))) lookup.set(headingKey(name),field);

// Headings the format has no field for. Their cells are worth keeping as printed.
export const keptFields = ["gap"];
export const fieldOf = heading => lookup.get(headingKey(heading));
export const lapHeading = heading => /^(?:lap|runde|tour|vuelta|giro|volta|ronde|l)0*(\d+)$/.exec(headingKey(heading))?.[1];
export const roundHeading = heading =>
  /^(?:r|rd|round|run|heat|h|q|qual|qualifier|qualifying|main|leg|lauf|manche|manga|serie)0*(\d+)$/.exec(headingKey(heading))?.[1];
export const isTotal = text => /^(?:total|totals|sum|average|gesamt|summe|totaal|totale|totaux|totales|totais|合計)$/.test(headingKey(text));
