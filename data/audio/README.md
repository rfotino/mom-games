# Card movement audio

The three swishes in `public/audio/card.ogg` come from separate gestures in *Playing cards on a wooden table* by **snuq** (March 20, 2021). The artist recorded a physical deck close to a Zoom H5 with its XYH-5 microphone. The source is CC0 1.0. [Recording and author](https://freesound.org/people/snuq/sounds/564128/) · [CC0 dedication](https://creativecommons.org/publicdomain/zero/1.0/)

## Source and edit

The edit uses the [high-quality stereo MP3 preview](https://cdn.freesound.org/previews/564/564128_398110-hq.mp3). Its SHA-256 is `b45f9daaab4e567e6588546627470eaa6413530b2d68c2db6005bcb53b6fa5a9`. Source times below refer to the decoded preview, with the decoder's MP3 gapless trim applied.

| Take | Source interval | Tempo multiplier | Edited duration | Sprite offset | Decoded peak |
| --- | --- | --- | --- | --- | --- |
| 1 | 15.665–15.860 s | 1.00 | 195 ms | 0.000 s | −5.68 dBFS |
| 2 | 18.428–18.585 s | 1.00 | 157 ms | 0.320 s | −6.36 dBFS |
| 3 | 57.950–58.249 s | 1.38 | 218 ms | 0.640 s | −5.24 dBFS |

1. Decode with FFmpeg to mono 48,000 Hz float samples before cutting. Each cut starts at the nearest sample and ends immediately before the rounded end sample.
2. For each cut pass the float samples through the FFmpeg chain `atempo=<multiplier>,highpass=f=350,highshelf=f=4100:g=-11,lowpass=f=5400`. The third stroke is quicker with its pitch preserved.
3. Apply linear 8 ms fade-in and 22 ms fade-out ramps from and to zero. Normalize each cut to a sample peak of −5.5 dBFS.
4. Place each cut at its listed offset in a silent 46,080-sample mono buffer. Encode with FFmpeg's `libvorbis -q:a 5` at 48,000 Hz. The resulting sprite is 0.960 s long and includes source and CC0 identification in its Vorbis comments.

The original preview and editing intermediates are kept locally under the ignored `artifacts/card-swish/` directory. The game only loads the finished 10,457-byte sprite, which is included in its offline inventory.
