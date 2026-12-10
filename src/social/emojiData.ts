// A compact, curated set of about 260 common emoji with gemoji / Slack style shortcodes. No dependency.
// Each entry is `name|alias char`; entries are comma separated, groups in picker order.
export const EMOJI_GROUPS: ReadonlyArray<readonly [group: string, entries: string]> = [
  [
    'smileys',
    'smile 😄,grin 😁,joy 😂,rofl 🤣,smiley 😃,laughing 😆,sweat_smile 😅,wink 😉,blush 😊,innocent 😇,slight_smile 🙂,upside_down 🙃,heart_eyes 😍,star_struck 🤩,kissing_heart 😘,yum 😋,thinking 🤔,unamused 😒,roll_eyes 🙄,smirk 😏,relieved 😌,pensive 😔,sleeping 😴,nerd_face 🤓,sunglasses 😎,partying_face 🥳,hugs 🤗,pleading_face 🥺,cry 😢,sob 😭,scream 😱,angry 😠,rage 😡,open_mouth 😮,flushed 😳,exploding_head 🤯,skull 💀,ghost 👻,alien 👽,robot 🤖,poop 💩,see_no_evil 🙈,facepalm 🤦,shrug 🤷',
  ],
  [
    'hands',
    '+1|thumbsup 👍,-1|thumbsdown 👎,wave 👋,clap 👏,raised_hands 🙌,pray 🙏,ok_hand 👌,v ✌️,crossed_fingers 🤞,metal 🤘,call_me 🤙,love_you 🤟,muscle 💪,point_up 👆,point_down 👇,point_left 👈,point_right 👉,fist 👊,raised_hand ✋,handshake 🤝,eyes 👀,brain 🧠,dancer 💃,man_dancing 🕺',
  ],
  [
    'music',
    'musical_note 🎵,notes 🎶,headphones 🎧,radio 📻,microphone|mic 🎤,studio_mic 🎙️,guitar 🎸,violin 🎻,saxophone 🎷,trumpet 🎺,drum 🥁,keyboard 🎹,musical_score 🎼,sliders 🎚️,knobs 🎛️,loudspeaker 📢,mega 📣,speaker 🔈,loud_sound 🔊,mute 🔇,bell 🔔,cd 💿,tv 📺,play ▶️,pause ⏸️,stop ⏹️,repeat 🔁,shuffle 🔀,video_game 🎮',
  ],
  [
    'party',
    'tada|party 🎉,confetti_ball 🎊,balloon 🎈,gift 🎁,birthday 🎂,champagne 🍾,clinking_glasses 🥂,fireworks 🎆,sparkler 🎇,sparkles ✨,trophy 🏆,medal 🏅,crown 👑,rocket 🚀,fire 🔥,boom 💥,star ⭐,star2 🌟,dizzy 💫,zap ⚡,rainbow 🌈,sunny ☀️,moon 🌙,full_moon 🌕,cloud ☁️,snowflake ❄️,ocean 🌊,mirror_ball 🪩,gem 💎,moneybag 💰,money_wings 💸',
  ],
  [
    'animals',
    'cat 🐱,cat2 🐈,dog 🐶,dog2 🐕,fox 🦊,wolf 🐺,bear 🐻,polar_bear 🐻‍❄️,panda 🐼,koala 🐨,tiger 🐯,lion 🦁,monkey 🐒,hear_no_evil 🙉,speak_no_evil 🙊,gorilla 🦍,raccoon 🦝,sloth 🦥,otter 🦦,hedgehog 🦔,rabbit|bunny 🐰,mouse 🐭,hamster 🐹,unicorn 🦄,horse 🐴,zebra 🦓,cow 🐮,pig 🐷,boar 🐗,frog 🐸,chicken 🐔,chick 🐤,penguin 🐧,bird 🐦,owl 🦉,eagle 🦅,duck 🦆,parrot 🦜,flamingo 🦩,peacock 🦚,bat 🦇,butterfly 🦋,bee|honeybee 🐝,ladybug 🐞,bug 🐛,snail 🐌,spider 🕷️,turtle 🐢,snake 🐍,lizard 🦎,dragon 🐉,dino|t-rex 🦖,octopus 🐙,squid 🦑,fish 🐟,tropical_fish 🐠,blowfish 🐡,dolphin 🐬,whale 🐳,shark 🦈,crab 🦀,paw_prints|paws 🐾',
  ],
  [
    'food',
    'coffee ☕,tea 🍵,beer 🍺,beers 🍻,wine 🍷,cocktail 🍸,tropical_drink 🍹,pizza 🍕,hamburger 🍔,fries 🍟,taco 🌮,sushi 🍣,ramen 🍜,cake 🍰,cookie 🍪,ice_cream 🍨,chocolate 🍫,popcorn 🍿,apple 🍎,banana 🍌,strawberry 🍓,watermelon 🍉,avocado 🥑,eggplant 🍆',
  ],
  [
    'symbols',
    'heart ❤️,orange_heart 🧡,yellow_heart 💛,green_heart 💚,blue_heart 💙,purple_heart 💜,black_heart 🖤,broken_heart 💔,sparkling_heart 💖,two_hearts 💕,100 💯,check|white_check_mark ✅,x ❌,warning ⚠️,question ❓,exclamation ❗,zzz 💤,bulb 💡,lock 🔒,key 🔑,link 🔗,pushpin 📌,bookmark 🔖,hourglass ⌛,alarm_clock ⏰,bomb 💣,no_entry 🚫,arrow_up ⬆️,arrow_down ⬇️,arrow_left ⬅️,arrow_right ➡️,new 🆕,cool 🆒,ok 🆗,sos 🆘,speech_balloon 💬',
  ],
]
