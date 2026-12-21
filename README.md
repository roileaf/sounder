# Sounder

A sound director for Foundry VTT (v13+): it knows your whole audio library, reads the scene, and puts the right music and ambience on with one click. It also plays Syrinscape directly.

Open Sounder from the button at the top of the **Playlists** sidebar (or bind a key under *Configure Controls*).

**Full guide with screenshots: [the Sounder wiki](https://github.com/roileaf/sounder/wiki).**

## The deck

Two slots show what the table hears:

- **Music**: one track at a time, with play/pause, skip, stop, a seek bar you click to jump, and a volume slider. Switching music crossfades: the old track fades out while the new one fades in.
- **Ambience**: a soundscape or a live mix of looping layers, with a master level and a level per layer. The bookmark button saves the live mix as a soundscape and can link it to the scene.

*Fade out everything* stops all of it, Syrinscape included.

Under the track's name the deck says **why it plays**: you picked it, the director did (with the scene's tags it matched), a fight started, a soundscape brought it, or its playlist moved on. In the mini player, point at the small icon before the playlist's name.

## The director

Sounder indexes every playlist track in the world and tags it from its name, file path, playlist and folders (forest, swamp, tavern, cave, rain, night, combat, …). It sorts each track into music, ambience or effect.

It then reads the active scene: its name, folders, background, playlist, darkness, weather and combat. From that it suggests music and up to two ambience layers. *Play this* applies the suggestion.

- **Off**: no suggestions.
- **Suggest**: the suggestion is shown; you decide.
- **Autopilot**: when a scene is activated, its suggestion plays by itself (unless the scene has a soundscape or a Foundry playlist of its own).

What you play on a scene is remembered, so the director learns your taste.

**Never suggest this.** The 🚫 button beside the suggestion (open its details if it shows as one line) keeps a sound out of the director's picks, on this scene or everywhere: its suggestions, autopilot and fight music. **Never suggest** in the window's menu (⋮) shows what is left out and lets it back in. You can still play those sounds yourself.

### Soundscapes the director builds

When the scene names a place (forest, swamp, cave, city…), the director can build a whole soundscape for it: fitting music, up to two ambience layers, spot effects for the place, and sounds for the **creatures** on the scene. Press **Build** in the director panel or the mini player. It is saved once per biome ("Forest · Night", "Swamp · Rain") and reused whenever you're in such a place again; edit it like any soundscape and the director keeps your version. On Autopilot it builds and plays by itself.

**Creature sounds.** Sounder reads each visible creature's name and its type or traits, in any game system (PF2e and SF2e traits, D&D 5e types such as "fiend (demon)", plain fields elsewhere). Traits count more than names, and a narrow trait more than a broad one. It then finds effects voiced by them in your playlists and in Syrinscape: a wolf howls, a boggard croaks, a Shadow hisses like a specter. A Syrinscape one-shot named only "Growl 2" counts when its soundset names the creature. Attacks, deaths and spells are left out, and so are hidden tokens, so a sound never gives an ambush away. Place or reveal a creature mid-session and its sounds join the playing soundscape within a moment.

The **Creature sounds** window (paw button, or the module settings) shows each creature on the scene, the words Sounder read from it, and the sounds it would get, with a preview. Below is the table that links your system's words to how sounds are named (Syrinscape uses D&D names): `boggard → frog, croak`, `fiend → demon, devil`. Change any row, add your own, or click a creature's unlinked word to start one.

**In the mini player.** A *Creatures here* row lists sounds for the creatures on the scene. Select a creature's token and it narrows to that creature's sounds (hidden tokens too, since you picked them). Each sound has a headphones button to **listen first** (only you hear it) and a button to **play it for everyone**; sounds with several variants pick one at random each time.

**Music that fits the moment.** Outside combat the director avoids loud, busy tracks for quiet scenes (night, calm, sad, mystery), going by how each track was heard to sound.

## Library and effects

Every sound you own is in one list, best fit for the scene first. Filter it by kind and tags, or search. The play button does the right thing for each kind: music becomes the music, ambience is added as a layer, effects play once for everyone. The headphones button previews a sound for you alone.

The **Effects** tab is a pad of one-shot sounds that fit the scene, with your favourites on top.

## Listening to your tracks

Sounder doesn't only read track names: the GM's browser listens to each playlist file once, in the background, and measures its tempo, energy, brightness and whether it sounds major or minor. Music earns mood tags from how it sounds (combat, boss, heroic, tension, dark, sad, calm, festive), on top of what its name says, so the director can pick a triumphant track even when it's called "Track 12". Every file also gets its real length, which keeps long loops out of the spot effects, and its musical key: when the director picks the next track, one in the same or a neighbouring key as what's playing wins a close call, so changes sound smooth. A mood heard in the audio never contradicts the name (a track called "Action" is never tagged sad).

Syrinscape music can't be listened to (Syrinscape doesn't let other sites read its audio), so it keeps the tags from its name and soundset.

What it hears also shapes playback, each part with its own setting:

- **Even volume**: loud music, ambience and soundscape layers are turned down to the usual loudness, so changing sounds jumps less in volume. Nothing ever plays louder than you set it, and your volume sliders still work on top.
- **Skip silence**: music, ambience and soundscape layers start where the sound begins and end where it stops, and loops leave out the dead air.
- **No music in ambience**: ambience files with music in them are marked, and the director never picks them as ambience.
- **Combat music from its peak**: when the director starts combat music that builds up slowly, it starts where the track reaches full strength.

Long mixes (over 10 minutes) are heard in pieces from across the whole file, not just their start.

The **Track analyzer** (wave button in the Sounder window's header) shows what was heard in each track: length, tempo, energy, scale and key, and mood tags. Preview and sort tracks, pause or redo the listening, and switch the four options above from its footer. **Click a track's scale, key or tags to correct them**: your correction always wins, also for the director. The **More like this** button on a row lists the tracks that sound most like it. Results are saved once in `Data/sounder-data` and shared by every world and every GM browser.

## Soundscapes

A soundscape is a whole place in sound:

- **Ambience layers**: looping sounds that play together, each at its own level.
- **Spot effects**: short sounds at random times, each from a random side. List one file per line, or use a wildcard such as `sounds/birds/*.ogg`. Or drag sounds from the Sounder library onto the editor, or click the **+** on a sound while an editor is open.
- **Music**: a track or a playlist.
- **Syrinscape**: a mood and looping elements, saved from the live mix.

Link a soundscape to a scene and it plays when the scene is activated. Mark one for combat and it takes over when combat starts, then hands back what was playing when combat ends.

## Syrinscape

Sounder talks to Syrinscape Online directly. No other module is needed.

1. Get your auth token from [syrinscape.com/account/auth-token](https://syrinscape.com/account/auth-token/).
2. Paste it into Sounder's *Syrinscape auth token* setting. It is stored only in that browser and never shared with players.

Your Syrinscape moods and elements then appear in the library next to your playlists: music as music, loops as ambience, one-shots as effects, and moods under their own filter. The director can pick them too (you can turn that off). A Syrinscape strip on the deck shows what is playing, with a volume slider and stop buttons.

To hear Syrinscape inside Foundry, keep *Play Syrinscape inside Foundry* on. It loads Syrinscape's official web player from syrinscape.com, and everyone joins the GM's Syrinscape session. If your table uses the Syrinscape app instead, turn it off. When another Syrinscape module is active, Sounder leaves playback to it.

The library is fetched once a week (Syrinscape asks integrations not to fetch it more often). The refresh button on the strip reloads it.

## Other sound modules

Sounder works with the sound modules people already use. Each one has its own switch in the settings, all on by default.

- **Content modules with playlist compendiums** (Michael Ghelfi Studios, Baileywiki and most music packs): their tracks join the library without importing anything. Ambience and effects play straight from the pack. A music track's playlist is imported once, into a *Sounder · imported sounds* folder, the first time it plays.
- **MGS Toolbox** (Michael Ghelfi Studios): the streamed MGS effects you own join the library as effects, spot effects and creature sounds, and MGS Toolbox plays them for the whole table. MGS tracks you downloaded or stream get the catalogue's keywords and moods as tags. MGS effects have no listening first on your computer alone.
- **Soundbrett, PF2e Creature Sounds, SoundFx Library and Moulinette's downloads**: these keep sound files in folders instead of playlists. Sounder lists their files (Soundbrett's own names and tags included), and creature takes match the creatures on your scene. *Extra sound folders* adds folders of your own.
- **dScryb**: with the dScryb module, the dScryb music, ambience and effects your account owns join the library, for the director, soundscapes and creature sounds. They stream from dScryb to every player. When Sounder starts music it stops dScryb's, and it reminds you to keep only one module's combat music on. A spot effect can also name a dScryb effect: `dscryb:Sword Clash`.
- **Moulinette Soundboards** plays its pads through world playlists, so Sounder already sees them.
- **Monk's Sound Enhancements**: an actor's own sound shows first in the mini player's Creatures here row when that token is selected.

## Combat music that follows the fight

When the director picks the fight music (no combat playlist or combat soundscape is set), it reads the encounter. In PF2e that is the threat rating and the party level:

- **Threat:** trivial and low fights get ordinary combat music; severe and extreme ones lean on boss tracks.
- **Boss:** when a foe two or more levels above the party is in the fight, it switches to boss music.
- **Turning point:** when the foes are down to a quarter of their total hit points, it switches to heroic music to carry the finish.

It only ever moves forward, never back down. Each fight also takes a different pick than the last few did. Turn it off with **Combat music follows the fight**.

## Area soundscapes

Give a scene region the **Sounder: soundscape** behavior and pick a soundscape. While the party stands in the region, it plays; when everyone has left, the sound from before comes back. Regions can overlap or nest (a tavern inside a town): the one entered last wins. Only player tokens count unless you untick **Only player tokens**. Areas wait while a fight is on.

## Journal links

Write `@Sounder[Murky Swamp]` in a journal page and it becomes a play button (click again to stop). Add a label with `@Sounder[Murky Swamp]{Into the bog}`. Links can also name a track, playlist or Syrinscape id, or `@Sounder[stop]` to fade out everything. The book button on a soundscape card copies its link. Only the GM can play them; players see the link.

Drag a soundscape card from the Soundscapes tab into a journal page you're editing and the link is written for you. Links name the soundscape's id, so renaming it doesn't break them.

## Finding broken sounds

Moved or renamed a sound folder? **Find broken sounds** in the window's menu (⋮) looks for every file your playlists and soundscapes use and lists the ones that are gone, with buttons that open the playlist or soundscape using each. It changes nothing by itself. Files on other sites that don't allow checking are counted, not listed.

## Moving from Playlist Plus

Playlist Plus keeps its soundscapes in the world even when the module is off. Open Sounder's window menu (⋮) and choose **Import from Playlist Plus**:

- Soundscapes come over with their music playlist, ambient tracks, effects and Syrinscape moods and elements. YouTube tracks can't come along. Running it again skips soundscapes already imported.
- Journal links that played a soundscape through a Playlist Plus macro become `@Sounder[...]` links with the same label. Other macro links (traps, doors, map browsers) stay as they are.
- Each changed journal page keeps its text from before, and **Undo journal changes** in the same dialog puts it back.

## Settings

Every feature has its own switch in the module settings. They are sorted into folding groups: Director, Music and volume, Combat, Scenes and soundscapes, Windows and buttons, Where sounds come from, and Syrinscape. The search box looks inside closed groups too.

## Macro API

```js
const sounder = game.modules.get("sounder").api;
sounder.activate("Dark Forest");   // a soundscape, by name or id
sounder.stop();
sounder.playSuggestion();          // play what the director suggests
sounder.stopEverything();
sounder.syrinscape.stopAll();
sounder.toggle();                  // open/close the window
sounder.analyzer();                // open/close the track analyzer
sounder.analyzeAudio({ force: true }); // listen to every track again
sounder.buildSceneSoundscape();    // build (or reuse) the director's soundscape for this place and play it
sounder.creatureSounds();          // open the creature sounds window
```

## License

GPL-3.0-only
