'use strict';
// Every word outside the speech bubbles, in English and Tamil. Speech is in src/lines.js.
const STRINGS = {
  en: {
    bless: 'Blessing', vel: 'Vel light', fan: 'Open/close fan', fly: 'Fly', dance: 'Dance', sleep: 'Sleep',
    activities: 'Activities', explore: 'Explore my windows', mango: 'Mango', race: 'Race around the world',
    butterfly: 'Butterfly', rooster: 'Rooster', meditate: 'Meditate', rain: 'Rain dance',
    veldrill: 'Vel practice', feed: 'Feed the peacock', water: 'Drink water',
    kavadi: 'Kavadi dance', deepam: 'Karthigai lamps', fireworks: 'Fireworks', kite: 'Fly a kite',
    pongal: 'Pongal', surasamharam: 'The vel\'s victory', newyear: 'New Year gift',
    roam: 'Roam and activities on their own', talk: 'Talk to me', sound: 'Sound', soundToggle: 'Sound on/off',
    startup: 'Start with Windows', size: 'Size', small: 'Small', medium: 'Medium', large: 'Large',
    changeName: 'Change my name...', settings: 'Dashboard...', bringBack: 'Bring him back', hide: 'Hide', show: 'Show', quit: 'Quit',

    vanakkam: 'Vanakkam!', askName: 'What should Murugan call you?', nameHint: 'Your name stays on this PC.',
    start: 'Start', skip: 'Skip', save: 'Save', cancel: 'Cancel', welcomeTitle: 'Welcome', renameTitle: 'Change my name',

    settingsTitle: 'Dashboard', character: 'Character', current: 'On your desktop now', choose: 'Choose', isNew: 'New',
    updateButton: 'Get new characters and updates', version: 'Version {v}',
    idle: 'Checks online only when you press it.',
    checking: 'Looking for something new...', latest: '✓ You are up to date.',
    downloading: 'Downloading version {v}: {p}%', installing: 'Installing. Murugan will be back in a moment.',
    offline: 'No internet connection. Please try again later.', failed: 'The update did not work. Please try again later.',
    portable: 'The portable version cannot update itself. Get the new one from the download page.',
    source: 'Updates work in the installed app.', openPage: 'Open the download page',
    language: 'Language', yourName: 'Your name', noName: 'Not set', saved: '✓ Saved', unsaved: 'You have changes to save', undo: 'Undo',
    reminder: 'Remind me to drink water', off: 'Off', every: 'Every {m} minutes', everyHour: 'Every hour',
    everyTwo: 'Every 2 hours', everyHalfMore: 'Every hour and a half',
  },
  ta: {
    bless: 'ஆசீர்வாதம்', vel: 'வேல் ஒளி', fan: 'தோகை விரி/மடக்கு', fly: 'பற', dance: 'நடனம்', sleep: 'உறக்கம்',
    activities: 'செயல்பாடுகள்', explore: 'என் ஜன்னல்களில் உலா', mango: 'மாம்பழம்', race: 'உலகைச் சுற்றும் பந்தயம்',
    butterfly: 'பட்டாம்பூச்சி', rooster: 'சேவல்', meditate: 'தியானம்', rain: 'மழை நடனம்',
    veldrill: 'வேல் பயிற்சி', feed: 'மயிலுக்கு உணவு', water: 'தண்ணீர் குடி',
    kavadi: 'காவடி ஆட்டம்', deepam: 'கார்த்திகை தீபம்', fireworks: 'வாணவேடிக்கை', kite: 'பட்டம் விடு',
    pongal: 'பொங்கல்', surasamharam: 'சூரசம்ஹாரம்', newyear: 'புத்தாண்டுப் பரிசு',
    roam: 'தானாகவே உலாவட்டும்', talk: 'என்னுடன் பேசட்டும்', sound: 'ஒலி', soundToggle: 'ஒலி இயக்கு/நிறுத்து',
    startup: 'Windows உடன் தொடங்கு', size: 'அளவு', small: 'சிறியது', medium: 'நடுத்தரம்', large: 'பெரியது',
    changeName: 'என் பெயரை மாற்று...', settings: 'முகப்பு...', bringBack: 'மீண்டும் வரவழை', hide: 'மறை', show: 'காட்டு', quit: 'வெளியேறு',

    vanakkam: 'வணக்கம்!', askName: 'முருகன் உங்களை எப்படி அழைக்க வேண்டும்?', nameHint: 'உங்கள் பெயர் இந்தக் கணினியில் மட்டுமே இருக்கும்.',
    start: 'தொடங்கு', skip: 'தவிர்', save: 'சேமி', cancel: 'ரத்து செய்', welcomeTitle: 'வணக்கம்', renameTitle: 'என் பெயரை மாற்று',

    settingsTitle: 'முகப்பு', character: 'கதாபாத்திரம்', current: 'இப்போது உங்கள் திரையில்', choose: 'தேர்ந்தெடு', isNew: 'புதியது',
    updateButton: 'புதிய கதாபாத்திரங்கள், புதுப்பிப்புகளைப் பெறு', version: 'பதிப்பு {v}',
    idle: 'நீங்கள் அழுத்தும்போது மட்டுமே இணையத்தில் தேடும்.',
    checking: 'புதியவை உள்ளனவா என்று பார்க்கிறது...', latest: '✓ உங்களிடம் இருப்பதே புதிய பதிப்பு.',
    downloading: 'பதிப்பு {v} பதிவிறங்குகிறது: {p}%', installing: 'நிறுவப்படுகிறது. முருகன் சற்று நேரத்தில் திரும்புவார்.',
    offline: 'இணைய இணைப்பு இல்லை. பிறகு முயலுங்கள்.', failed: 'புதுப்பிக்க முடியவில்லை. பிறகு முயலுங்கள்.',
    portable: 'இந்த வகைப் பதிப்பு தானாகப் புதுப்பிக்காது. பதிவிறக்கப் பக்கத்தில் புதியதைப் பெறுங்கள்.',
    source: 'நிறுவிய செயலியில் மட்டுமே புதுப்பிக்க முடியும்.', openPage: 'பதிவிறக்கப் பக்கத்தைத் திற',
    language: 'மொழி', yourName: 'உங்கள் பெயர்', noName: 'இல்லை', saved: '✓ சேமிக்கப்பட்டது', unsaved: 'மாற்றங்களைச் சேமிக்கவும்', undo: 'மீட்டமை',
    reminder: 'தண்ணீர் குடிக்க நினைவூட்டு', off: 'வேண்டாம்', every: '{m} நிமிடம்', everyHour: '1 மணி நேரம்',
    everyTwo: '2 மணி நேரம்', everyHalfMore: '1½ மணி நேரம்',
  },
};
const LANGUAGES = Object.keys(STRINGS);
const strings = (lang) => ({ ...STRINGS.en, ...STRINGS[lang] });
module.exports = { LANGUAGES, strings };
