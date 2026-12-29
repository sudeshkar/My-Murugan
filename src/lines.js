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
    'One thing at a time, {n}. There is no hurry.', 'Did you eat, {n}? Work can wait a little.',
    'You are stronger than you think, {n}.', 'A mistake, {n}? Try again. I am cheering for you!',
    'Smile, {n}! My peacock is watching you.', 'Look out of the window, {n}. What do you see?',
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
  swing: ['Whee! A swing on your window, {n}!', 'I can see your work from up here, {n}!', 'Swing with me, {n}!'],
  kavadi: ['My kavadi dance, {n}! Vel Vel!', 'Can you hear the drums, {n}? Dance with me!', 'Feathers, flowers and bells! Look, {n}!'],
  kavadiDone: ['Arohara! How was my kavadi dance, {n}?', 'What a dance, {n}! My feet are still jumping.'],
  deepam: ['Karthigai Deepam, {n}! Let us light the lamps.', 'One lamp, then another. Watch, {n}!', 'A little light for your home, {n}.'],
  deepamDone: ['May your home be full of light, {n}!', 'See, {n}? Even a small lamp sends the dark away.'],
  fireworks: ['Fireworks, {n}! Look up!', 'Shall we light up the sky, {n}?', 'Ready, {n}? Three, two, one...'],
  fireworksDone: ['Did you see my vel in the sky, {n}?', 'That last one was for you, {n}!'],
  kite: ['Good wind today, {n}! Up goes my kite!', 'Come, {n}, let us fly a kite!', 'Higher, higher! Watch my kite, {n}!'],
  kiteDone: ['It nearly took me along, {n}!', 'Kites rise against the wind, {n}. So will you!'],
  pongal: ['Come, {n}, let us make pongal!', 'The pot is on, {n}. Wait till it boils over!', 'Sugarcane and sweet pongal, {n}! Some for you too.'],
  pongalDone: ['Pongalo Pongal, {n}!', 'It boiled over, {n}! May your joy overflow too.'],
  surasamharam: ['Vel Vel! Vetrivel!', 'A dark cloud, {n}? My vel is ready!', 'Do not be afraid, {n}. Watch my vel shine!'],
  surasamharamDone: ['Vetrivel! What is there to fear now, {n}?', 'Look, {n}! Even the dark became a feather.'],
  countdown: ['Count with me, {n}! The new year is almost here!', 'Ten seconds, {n}! Ready to count with me?'],
  newyear: ['A gift for you, {n}! Shall we open it?', 'Look, {n}! I kept a surprise for you.', 'This one is only for you, {n}. Watch!'],
  newyearYear: ['Happy New Year {y}, {n}!', 'Welcome, {y}! Happy New Year, {n}!', '{y} is here, {n}! Happy New Year!'],
  newyearDone: [
    'Good health to you, {n}, all through the year.', 'Be brave this year, {n}. I walk beside you.',
    'May all your work succeed this year, {n}. Vetrivel!', 'My vel will guard you all year, {n}. Be happy!',
  ],
  newyearHello: ['Happy New Year, {n}! I am here with you.', 'Vanakkam, {n}! A bright new year to you.', 'A new year, {n}! Let us begin with a smile.'],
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
    'ஒரு நேரத்தில் ஒரு வேலை போதும், {n}. அவசரமில்லை.', 'சாப்பிட்டாயா, {n}? வேலை சற்றுக் காத்திருக்கட்டும்.',
    'நீ நினைப்பதை விட உனக்கு வலிமை அதிகம், {n}.', 'தவறு நேர்ந்ததா, {n}? பரவாயில்லை, மீண்டும் முயற்சி செய்.',
    'கொஞ்சம் சிரி, {n}! என் மயில் உன்னையே பார்க்கிறது.', 'ஜன்னலுக்கு வெளியே சற்றுப் பார், {n}. கண்களுக்கு நல்லது.',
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
  swing: ['உன் ஜன்னலில் என் ஊஞ்சல், {n}!', 'மேலிருந்து உன் வேலையைப் பார்க்கிறேன், {n}!', 'வா, {n}, ஊஞ்சல் ஆடலாம்!'],
  kavadi: ['என் காவடி ஆட்டம், {n}! வேல் வேல்!', 'மேளம் கேட்கிறதா, {n}? வா, ஆடலாம்!', 'மயிலிறகு, மலர், மணி! என் காவடியைப் பார், {n}!'],
  kavadiDone: ['அரோகரா! என் காவடி ஆட்டம் எப்படி, {n}?', 'என்ன ஆட்டம், {n}! என் கால்கள் இன்னும் ஆடுகின்றன.'],
  deepam: ['கார்த்திகை தீபம், {n}! வா, விளக்கேற்றலாம்.', 'ஒவ்வொரு விளக்காக ஏற்றுகிறேன். பார், {n}!', 'உன் வீட்டுக்கும் ஒரு சிறு ஒளி, {n}.'],
  deepamDone: ['உன் இல்லம் ஒளியால் நிறையட்டும், {n}!', 'பார்த்தாயா, {n}? சிறு விளக்கும் இருளை நீக்கும்.'],
  fireworks: ['வாணவேடிக்கை, {n}! மேலே பார்!', 'வானத்தை ஒளிர வைக்கலாமா, {n}?', 'தயாரா, {n}? மூன்று, இரண்டு, ஒன்று...'],
  fireworksDone: ['வானத்தில் என் வேல் தெரிந்ததா, {n}?', 'கடைசி வாணம் உனக்காகத்தான், {n}!'],
  kite: ['நல்ல காற்று, {n}! என் பட்டம் பறக்கப் போகிறது!', 'வா, {n}, பட்டம் விடலாம்!', 'உயரே, உயரே! என் பட்டத்தைப் பார், {n}!'],
  kiteDone: ['பட்டம் என்னையே தூக்கிச் செல்லப் பார்த்தது, {n}!', 'எதிர்காற்றில்தான் பட்டம் உயரும், {n}. நீயும்தான்!'],
  pongal: ['வா, {n}, பொங்கல் வைக்கலாம்!', 'பானை அடுப்பில் இருக்கிறது, {n}. பொங்கட்டும், பார்!', 'கரும்பும் சர்க்கரைப் பொங்கலும், {n}! உனக்கும் உண்டு.'],
  pongalDone: ['பொங்கலோ பொங்கல், {n}!', 'பொங்கிவிட்டது, {n}! உன் மகிழ்ச்சியும் பொங்கட்டும்.'],
  surasamharam: ['வேல் வேல்! வெற்றிவேல்!', 'கருமேகமா, {n}? என் வேல் இருக்கிறது!', 'பயப்படாதே, {n}. என் வேலின் ஒளியைப் பார்!'],
  surasamharamDone: ['வெற்றிவேல்! இனி பயம் எதற்கு, {n}?', 'பார், {n}! இருளும் மயிலிறகாக மாறிவிட்டது.'],
  countdown: ['என்னுடன் சேர்ந்து எண்ணு, {n}! புத்தாண்டு வருகிறது!', 'இன்னும் பத்து நொடி, {n}! எண்ணத் தயாரா?'],
  newyear: ['உனக்காக ஒரு பரிசு, {n}! திறக்கலாமா?', 'இங்கே பார், {n}! உனக்கு ஓர் ஆச்சரியம்!', 'இது உனக்கே உனக்கு, {n}. திறக்கிறேன், பார்!'],
  newyearYear: ['இனிய {y} புத்தாண்டு வாழ்த்துகள், {n}!', 'வருக, {y}! இனிய புத்தாண்டு வாழ்த்துகள், {n}!', '{y} பிறந்துவிட்டது, {n}! இனிய புத்தாண்டு வாழ்த்துகள்!'],
  newyearDone: [
    'ஆண்டு முழுவதும் நலமாக இரு, {n}.', 'இந்த ஆண்டும் துணிவாக இரு, {n}. நான் உன்னுடன் இருக்கிறேன்.',
    'உன் முயற்சிகள் எல்லாம் வெல்லட்டும், {n}! வெற்றிவேல்!', 'ஆண்டு முழுவதும் என் வேல் உனக்குத் துணை, {n}.',
  ],
  newyearHello: ['இனிய புத்தாண்டு வாழ்த்துகள், {n}!', 'வணக்கம், {n}! இந்தப் புத்தாண்டு இனிதாக அமையட்டும்.', 'புத்தாண்டு வந்துவிட்டது, {n}! புன்னகையுடன் தொடங்கு!'],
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
