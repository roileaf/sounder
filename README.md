# Sounder

A sound director for Foundry VTT (v13+): it knows your whole audio library, reads the scene, and puts the right music and ambience on with one click. It also plays Syrinscape directly.

Open Sounder from the button at the top of the **Playlists** sidebar (or bind a key under *Configure Controls*).

## The deck

Two slots show what the table hears:

- **Music**: one track at a time, with play/pause, skip, stop, a seek bar you click to jump, and a volume slider. Switching music crossfades: the old track fades out while the new one fades in.
- **Ambience**: a soundscape or a live mix of looping layers, with a master level and a level per layer. The bookmark button saves the live mix as a soundscape and can link it to the scene.

*Fade out everything* stops all of it, Syrinscape included.

## The director

Sounder indexes every playlist track in the world and tags it from its name, file path, playlist and folders (forest, swamp, tavern, cave, rain, night, combat, …). It sorts each track into music, ambience or effect.

It then reads the active scene: its name, folders, background, playlist, darkness, weather and combat. From that it suggests music and up to two ambience layers. *Play this* applies the suggestion.

- **Off**: no suggestions.
- **Suggest**: the suggestion is shown; you decide.
- **Autopilot**: when a scene is activated, its suggestion plays by itself (unless the scene has a soundscape or a Foundry playlist of its own).

What you play on a scene is remembered, so the director learns your taste.

## Library and effects

Every sound you own is in one list, best fit for the scene first. Filter it by kind and tags, or search. The play button does the right thing for each kind: music becomes the music, ambience is added as a layer, effects play once for everyone. The headphones button previews a sound for you alone.

The **Effects** tab is a pad of one-shot sounds that fit the scene, with your favourites on top.

## Soundscapes

A soundscape is a whole place in sound:

- **Ambience layers**: looping sounds that play together, each at its own level.
- **Spot effects**: short sounds at random times, each from a random side. List one file per line, or use a wildcard such as `sounds/birds/*.ogg`.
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

## Settings

Every feature has its own switch in the module settings.

## Macro API

```js
const sounder = game.modules.get("sounder").api;
sounder.activate("Dark Forest");   // a soundscape, by name or id
sounder.stop();
sounder.playSuggestion();          // play what the director suggests
sounder.stopEverything();
sounder.syrinscape.stopAll();
sounder.toggle();                  // open/close the window
```

## License

GPL-3.0-only
