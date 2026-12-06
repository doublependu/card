

Make the following card games
1. big two
    - a free-for-all shedding game
2. crazy eights
3. solitaire
4. Doudizhu (Fight the Landlord)
5. Guandan (Throwing Eggs)
6. Shengji (Tractor)
7. Contract Bridge
    - include MiniBridge for learning purpose and simple fun

Each game should have its own folder and its own cloudflare deployment, i.e., worker name
Have the ability to deploy each card game on its own ("npm run deploy" in the game's folder) and all card games together

Use this as a reference: https://github.com/doublependu/poker
- ~/Repos/mine/public/poker
- environment: carpet, pillows
- cards
- shuffle
- etc

Like the reference, each game should have a tutorial mode



# General

- Loading page and pause screen should have 
    - a "fork me on github" link to encourage adaptation
    - a link to "more games on [Maize.Live](https://maize.live)"
- For now, the project should be deployed as a static website
- Prepare the project to deploy on cloudflare using wrangler with preview url = false
- Show the game's version in an unused corner of the game. 
    - template: "v.<first 4 letters of the deployed git commit>"
- If the project allows, use responsive design and make sure to use the full screen on both PC and mobile with different screen sizes and aspect ratio 
    - mobile: mid-game, transition between horizontal and vertical screen should work without incorrect scaling
    - mobile: if possible, should prevent touch-based zooms that the user can't zoom back out
- Should write scripts to play the game as a human player
    - make sure the game is balanced and fun for a human player
    - record the gameplay for reference but don't commit the recordings
    - use this to improve the gameplay and reduce bugs
- Add a link to download the entire game as a single html file to play offline



# Choice of technology

- If 3D rendering is needed, use [three.js](https://threejs.org/), unless stated otherwise
- If multiplayer is needed, use [p3p2](https://p3p2.me), unless stated otherwise
- If a Physics engine is needed, decide on what's best


