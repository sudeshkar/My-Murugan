// {n} is replaced by the user's name; without a name, "{n}" and its comma are removed.
const EN = {
  hello: ['Vanakkam, {n}! I am here with you.', 'Vanakkam, {n}! Shall we begin?'],
  morning: ['Good morning, {n}! May today go well.', 'A fresh morning, {n}. Start with a smile!'],
  afternoon: ['Good afternoon, {n}! Have you had lunch?'],
  evening: ['Good evening, {n}! You have done well today.'],
  night: ['It is late, {n}. Do not forget to rest.', 'Still awake, {n}? Sleep soon, I will keep watch.'],
  care: [
    'Are you okay, {n}? I am always by your side.', 'Why fear, {n}, when I am here?',
    'You are doing well, {n}. One step at a time.', 'Drink some water, {n}!',
    'Take a deep breath, {n}. You can do this.', 'Sit up straight, {n}, like my vel!',
    'If it is hard today, {n}, I am still with you.', 'Small steps, {n}. Even my peacock started small.',
    'Yaamirukka bayamen, {n}? I am here.', 'Rest your eyes for a moment, {n}.',
  ],
  bless: ['Blessings, {n}! May your work succeed.', 'Be happy, {n}. Be brave.', 'Vetri Vel! Victory to you, {n}!'],
  vel: ['Vetri Vel! Veera Vel!', 'May the vel clear your path, {n}!'],
  fan: ['Isn\'t he beautiful, {n}?'],
  carry: ['Whee! Where are we going, {n}?', 'Careful, {n}! Hold on tight!'],
  away: ['I will rest until you return, {n}.'],
  back: ['Welcome back, {n}! I missed you.', 'There you are, {n}!'],
  rest: ['{n}, you have worked for a long time. Stretch a little?', 'Break time, {n}! Five minutes, together.'],
  explore: ['Let me see what you are working on, {n}!', 'Hop, hop! I like this window!'],
  mango: ['A golden mango! This one is mine!', 'Mangoes, {n}! Do you want one too?'],
  eaten: ['Mmm, so sweet!'],
  race: ['Once around the world, {n}! Watch me!'], raced: ['I won, {n}! Did you see?'],
  butterfly: ['Shhh, {n}. Look, a butterfly!'], rooster: ['My rooster came to say hello, {n}!'],
  meditate: ['Om Saravana Bhava...'], rain: ['Rain, {n}! Now my peacock will dance!'],
  veldrill: ['Vel practice time, {n}!'], feed: ['Lunch time for my peacock!'],
  water: ['Water time, {n}! Drink with me.', '{n}, have you had some water? Come, let us drink together.', 'Drink before you feel thirsty, {n}!'],
  drunk: ['Ahh, so fresh! Now your turn, {n}.'],
  updated: ['I have been updated, {n}! Come and see what is new.'],
};
// He speaks to the user as a loving elder, so Tamil uses the close form of "you".
const TA = {
  hello: ['வணக்கம், {n}! நான் உன்னுடன் இருக்கிறேன்.', 'வணக்கம், {n}! தொடங்கலாமா?'],
  morning: ['காலை வணக்கம், {n}! இன்று நல்ல நாளாக அமையட்டும்.', 'புதிய காலை, {n}. புன்னகையுடன் தொடங்கு!'],
  afternoon: ['மதிய வணக்கம், {n}! சாப்பிட்டாயா?'],
  evening: ['மாலை வணக்கம், {n}! இன்று நன்றாக உழைத்தாய்.'],
  night: ['நேரமாகிவிட்டது, {n}. ஓய்வெடுக்க மறக்காதே.', 'இன்னும் தூங்கவில்லையா, {n}? சீக்கிரம் தூங்கு, நான் காவல் இருக்கிறேன்.'],
  care: [
    'நலமா, {n}? நான் எப்போதும் உன் அருகில் இருக்கிறேன்.', 'யாமிருக்க பயமேன், {n}?',
    'நன்றாகச் செய்கிறாய், {n}. ஒவ்வொரு படியாகச் செல்.', 'ஆழமாக மூச்சு விடு, {n}. உன்னால் முடியும்.',
    'நிமிர்ந்து உட்கார், {n}, என் வேல் போல!', 'இன்று கடினமாக இருந்தாலும், {n}, நான் உன்னுடன் இருக்கிறேன்.',
    'கண்களுக்குச் சற்று ஓய்வு கொடு, {n}.', 'சிறு சிறு அடிகள், {n}. என் மயிலும் சிறிதாகத்தான் இருந்தது.',
  ],
  bless: ['வாழ்க வளமுடன், {n}!', 'வெற்றி உனக்கே, {n}! வெற்றிவேல்!', 'மகிழ்ச்சியாக இரு, {n}. துணிவாக இரு.'],
  vel: ['வெற்றிவேல்! வீரவேல்!', 'வேல் உன் வழியைக் காக்கும், {n}!'],
  fan: ['என் மயில் அழகாக இருக்கிறதா, {n}?'],
  carry: ['ஹையா! எங்கே போகிறோம், {n}?', 'மெதுவாக, {n}! கெட்டியாகப் பிடி!'],
  away: ['நீ வரும் வரை ஓய்வெடுக்கிறேன், {n}.'],
  back: ['மீண்டும் வருக, {n}! உன்னைத் தேடினேன்.', 'வந்துவிட்டாயா, {n}!'],
  rest: ['{n}, நீண்ட நேரமாக வேலை செய்கிறாய். சற்று எழுந்து நடக்கலாமா?', 'ஓய்வு நேரம், {n}! ஐந்து நிமிடம், சேர்ந்தே.'],
  explore: ['என்ன வேலை செய்கிறாய் என்று பார்க்கிறேன், {n}!', 'தாவு, தாவு! இந்த ஜன்னல் எனக்குப் பிடித்திருக்கிறது!'],
  mango: ['தங்க மாம்பழம்! இது எனக்குத்தான்!', 'மாம்பழம், {n}! உனக்கும் வேண்டுமா?'],
  eaten: ['ஆஹா, என்ன இனிப்பு!'],
  race: ['உலகை ஒரு முறை சுற்றி வருகிறேன், {n}! பார்!'], raced: ['நான் வென்றுவிட்டேன், {n}! பார்த்தாயா?'],
  butterfly: ['உஷ், {n}. அங்கே பார், பட்டாம்பூச்சி!'], rooster: ['என் சேவல் உன்னைப் பார்க்க வந்திருக்கிறது, {n}!'],
  meditate: ['ஓம் சரவணபவ...'], rain: ['மழை, {n}! இனி என் மயில் ஆடும்!'],
  veldrill: ['வேல் பயிற்சி நேரம், {n}!'], feed: ['என் மயிலுக்குச் சாப்பாட்டு நேரம்!'],
  water: ['தண்ணீர் குடிக்கும் நேரம், {n}! என்னுடன் சேர்ந்து குடி.', '{n}, தண்ணீர் குடித்தாயா? வா, சேர்ந்து குடிக்கலாம்.', 'தாகம் வரும் முன்னே தண்ணீர் குடி, {n}!'],
  drunk: ['ஆஹா, குளிர்ச்சி! இப்போது உன் முறை, {n}.'],
  updated: ['நான் புதுப்பிக்கப்பட்டுவிட்டேன், {n}! புதியவற்றை வந்து பார்.'],
};
export const LINES = { en: EN, ta: TA };

const last = {};
export function pick(kind, name, lang = 'en') {
  const list = (LINES[lang] || EN)[kind]; if (!list) return '';
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === last[kind]) i = (i + 1) % list.length;
  last[kind] = i;
  return fill(list[i], name);
}
export function fill(line, name) {
  if (name) return line.replaceAll('{n}', () => name);
  const s = line.replace(/,? ?\{n\}, /g, m => (m.startsWith('{') ? '' : ', ')).replace(/,? ?\{n\}/g, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function greetingKind(hour) {
  return hour < 4 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 22 ? 'evening' : 'night';
}
