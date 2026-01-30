let express = require('express')
let app = express()
let {open} = require('sqlite')
let sqlite3 = require('sqlite3')
let path = require('path')
let bcrypt = require('bcrypt')
let jwt = require('jsonwebtoken')

let dbpath = path.join(__dirname, 'twitterClone.db')
app.use(express.json())
let db = null

let initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: dbpath,
      driver: sqlite3.Database,
    })
    app.listen(4000)
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
    process.exit(1)
  }
}

initializeDBAndServer()

let authenticateUser = (request, response, next) => {
  let jwtToken
  let authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'SECRET_KEY', async (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        next()
      }
    })
  }
}

app.post('/register/', async (request, response) => {
  let {username, password, name, gender} = request.body
  let sq = `SELECT * FROM user WHERE username='${username}'`
  let dbUser = await db.get(sq)
  if (dbUser === undefined) {
    if (password.length < 6) {
      response.status(400)
      response.send('Password is too short')
    } else {
      let hpw = await bcrypt.hash(password, 10)
      let cu = `INSERT INTO user(name,username,password,gender) 
      VALUES(
      '${name}',
      '${username}',
      '${hpw}',
      '${gender}')`
      await db.run(cu)
      response.status(200)
      response.send('User created successfully')
    }
  } else {
    response.status(400)
    response.send('User already exists')
  }
})

app.post('/login/', async (request, response) => {
  let {username, password} = request.body
  let sq = `
    SELECT * FROM user WHERE username='${username}';`
  let dbUser = await db.get(sq)
  if (dbUser === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    let ipm = await bcrypt.compare(password, dbUser.password)
    if (ipm) {
      let payload = {username: username}
      let jwtToken = jwt.sign(payload, 'SECRET_KEY')
      response.send({jwtToken: jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

app.get('/user/tweets/feed/', authenticateUser, async (request, response) => {
  let {username} = request
  let sf = `
  SELECT user.username as username, tweet.tweet as tweet,tweet.date_time as dateTime FROM (tweet JOIN user ON tweet.user_id=user.user_id)
  WHERE tweet.user_id IN 
  (SELECT follower.following_user_id FROM follower join user ON user.user_id=follower.follower_user_id 
  WHERE user.username='${username}')
  ORDER BY tweet.date_time DESC
  LIMIT 4;`
  let st = await db.all(sf)
  response.send(st)
})

app.get('/user/following/', authenticateUser, async (request, response) => {
  let {username} = request
  let sf = `
  SELECT user.name AS name FROM user JOIN follower ON user.user_id=follower.following_user_id
  WHERE follower_user_id=(SELECT user_id FROM user WHERE username='${username}');`
  let st = await db.all(sf)
  response.send(st)
})

app.get('/user/followers/', authenticateUser, async (request, response) => {
  let {username} = request
  let sf = `
  SELECT user.name AS name FROM user JOIN follower ON user.user_id=follower.follower_user_id
  WHERE following_user_id=(SELECT user_id FROM user WHERE username='${username}');`
  let st = await db.all(sf)
  response.send(st)
})

app.get('/tweets/:tweetId/', authenticateUser, async (request, response) => {
  let {username} = request
  let {tweetId} = request.params
  let fq = `SELECT tweet.tweet_id as tid FROM tweet
  WHERE user_id IN
  (SELECT follower.following_user_id
  FROM follower JOIN user ON follower.follower_user_id=user.user_id 
  WHERE user.username='${username}') AND tweet.tweet_id=${tweetId}`
  let ft = await db.get(fq)
  if (ft !== undefined) {
    let tlq = `
    SELECT COUNT() as likes FROM like WHERE tweet_id=${tweetId};`
    let tl = await db.get(tlq)
    let trq = `
    SELECT COUNT() as replies FROM reply WHERE tweet_id=${tweetId}`
    let tr = await db.get(trq)
    let tdq = `
    SELECT tweet,date_time FROM tweet WHERE tweet_id=${tweetId}`
    let td = await db.get(tdq)
    response.send({
      tweet: td.tweet,
      likes: tl.likes,
      replies: tr.replies,
      dateTime: td.date_time,
    })
  } else {
    response.status(401)
    response.send('Invalid Request')
  }
})

app.get(
  '/tweets/:tweetId/likes/',
  authenticateUser,
  async (request, response) => {
    let {username} = request
    let {tweetId} = request.params
    let fq = `SELECT tweet.tweet_id as tid FROM tweet
  WHERE user_id IN
  (SELECT follower.following_user_id FROM follower JOIN user ON follower.follower_user_id=user.user_id 
  WHERE user.username='${username}') AND tweet.tweet_id=${tweetId}`
    let ft = await db.get(fq)
    if (ft !== undefined) {
      let tlq = `
  SELECT user.username FROM like JOIN user ON like.user_id=user.user_id
  WHERE like.tweet_id=${tweetId};`
      let tl = await db.all(tlq)
      let ma = tl.map(i => i.username)
      response.send({likes: ma})
    } else {
      response.status(401)
      response.send('Invalid Request')
    }
  },
)

app.get(
  '/tweets/:tweetId/replies/',
  authenticateUser,
  async (request, response) => {
    let {username} = request
    let {tweetId} = request.params
    let fq = `SELECT tweet.tweet_id as tid FROM tweet 
    WHERE user_id IN 
    (SELECT follower.following_user_id FROM follower JOIN user ON follower.follower_user_id=user.user_id 
    WHERE user.username='${username}') AND tweet.tweet_id=${tweetId}`
    let ft = await db.get(fq)
    if (ft !== undefined) {
      let trq = `
  SELECT user.name as name,reply.reply FROM reply JOIN user ON reply.user_id=user.user_id
  WHERE reply.tweet_id=${tweetId};`
      let tr = await db.all(trq)
      response.send({replies: tr})
    } else {
      response.status(401)
      response.send('Invalid Request')
    }
  },
)

app.get('/user/tweets/', authenticateUser, async (request, response) => {
  let {username} = request
  let tq = `
  SELECT tweet.tweet_id as tweetId,tweet.tweet as tweet,tweet.date_time as datetime FROM tweet
  JOIN user ON tweet.user_id=user.user_id
  WHERE user.username='${username}'
  `
  let ts = await db.all(tq)
  let ma = []
  for (let i of ts) {
    let tweetId = i.tweetId
    let tlq = `
    SELECT COUNT(*) as likes FROM like WHERE tweet_id=${tweetId};`
    let tl = await db.get(tlq)
    let trq = `
    SELECT COUNT(*) as replies FROM reply WHERE tweet_id=${tweetId}`
    let tr = await db.get(trq)
    ma.push({
      tweet: i.tweet,
      likes: tl.likes,
      replies: tr.replies,
      dateTime: i.datetime,
    })
  }
  response.send(ma)
})

app.post('/user/tweets/', authenticateUser, async (request, response) => {
  let {username} = request
  let {tweet} = request.body
  let at = `
  INSERT INTO tweet(tweet)
  VALUES('${tweet}')`
  await db.run(at)
  response.send('Created a Tweet')
})

app.delete('/tweets/:tweetId/', authenticateUser, async (request, response) => {
  let {username} = request
  let {tweetId} = request.params
  let fq = `SELECT tweet.tweet_id as tid FROM tweet WHERE user_id IN (SELECT user_id FROM user WHERE username='${username}') AND tweet.tweet_id=${tweetId}`
  let ft = await db.get(fq)
  if (ft !== undefined) {
    let dq = `
    DELETE FROM tweet WHERE tweet_id=${tweetId}`
    await db.run(dq)
    response.send('Tweet Removed')
  } else {
    response.status(401)
    response.send('Invalid Request')
  }
})

module.exports = app
