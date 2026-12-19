## <ruby>[Taipingu](https://taipingu.link/)<rt>タイピング</rt></ruby> is a simple Japanese typing game, in the browser

![image](https://github.com/user-attachments/assets/fc1b44ea-119b-4194-9c0e-190ec209a5f3)

**※ You don't need a Japanese keyboard or Japanese language input software (IME) to play!**

# Features

- Thousands of sentences from [Tatoeba](https://tatoeba.org/en/sentences/search?from=jpn&sort=modified&trans_to=eng)
  - <ruby>Furigana<rt>ふりがな</rt></ruby> (optional)
  - Translation available in many languages
  - Audio recordings from native speakers
- 2 font styles
- Test your typing speed
- Control the number of unknown kanji readings per sentence (experimental)
- Four modes: Classic, Weak spots (sentences that target the words you get wrong), Speed challenge (beat the clock) and Reverse (English prompt, type the Japanese)
- Each sentence is judged Correct / Incorrect (configurable mistakes allowed), then Enter moves on
- Optional timer per sentence: run out of time and the run ends
- Hard mode: one switch hides furigana and the expected-letter hint together (or switch each separately)
- Vocabulary page with every word and kanji you have seen, exportable to Anki (all, words only, kanji only, or a selection)
- Hover a dashed-underlined kanji to look up its meaning online (kanjiapi.dev)
- Full-screen layout, light / dark / preset themes and custom colors

If you're learning Japanese, you win the game when your reading speed catches up to your typing speed.  
がんばって！

# Android app

The Android app is the same code as the website, wrapped with [Capacitor](https://capacitorjs.com/). `mobile.js` adds the phone-specific parts (on-screen keyboard input, back button) and does nothing on desktop.

Needs JDK 21 and the Android SDK (installing [Android Studio](https://developer.android.com/studio) gives you both).

```
bun install
bun run android:apk     # builds android/app/build/outputs/apk/debug/app-debug.apk
bun run android:open    # or open the project in Android Studio
```

After changing any web file, `bun run android:sync` copies it into the Android project (`www/` is generated, don't edit it).

Pushing to `main` also builds the APK on GitHub: open the **Android APK** workflow run and download the `taipingu-apk` artifact. Pushing a tag like `v1.0.1` attaches the APK to a GitHub release. To try the phone layout on a desktop, open the page with `?app` at the end of the URL.

# Want to contribute?

If you found a bug or if you want to suggest a feature, you can [open an issue](https://github.com/entibo/taipingu/issues).  
For questions and general feedback there's also the [discussions](https://github.com/entibo/taipingu/discussions/new/choose).

# Technical stuff

Sentence data is included in this repository.  
Audio recordings are served from Tatoeba.org.

This app is a single page (index.html) with styles (index.css) and Javascript:

- index.js — game flow, modes, judging, timers, settings UI
- store.js — settings, vocabulary and best scores (localStorage)
- theme.js — theme presets and the six base colors everything derives from
- dict.js — online word / kanji lookups (hover tooltip, Anki meanings)
- anki.js — Anki import file (tab-separated text with Anki headers)
- vocab-page.js — the Vocabulary page
- romaji.js — match keyboard input with characters in a Japanese sentence
- sentences/tatoeba/api.js — fetch random sentences based on settings

There is no tooling required to build this project but a few scripts are used to generate static assets:

- Sentences are downloaded from Tatoeba dumps, processed into JSON files and indexed by feature (translation language, audio, readings) so that they can be queried and fetched when this repo is deployed as a static site.

  ```sh
  # Fetch sentences, filter, index
  cd sentences/tatoeba
  make clean && make
  ```

- The font is Google Noto/Adobe Source Han (it has two names) (SIL Open Font License), in Sans and Serif styles, weighing around 4MB each. The former is subsetted to include only latin + the Japanese characters in the initial sentence to allow the page to load in a reasonable amount of time. There are more playful fonts out there but this one is very legible and has proportional character variants which are enabled on the furigana to make it more compact.

  ```sh
  # Generate subset for Noto Sans
  cd fonts
  make clean && make
  # Check using devtools that the page is able to
  # render all text using only the subset font.

  ```

## Todo

- track down "TODO" comments in the codebase
- cache buffered sentences in local storage for next startup
- display a loading indicator in case loading is slow or fails

# Other Japanese typing websites

- 🇯🇵 https://typing.playgram.jp/advanced/play/easy
- 🇯🇵 https://www.e-typing.ne.jp/