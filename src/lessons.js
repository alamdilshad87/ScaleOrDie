// Everything the game teaches: the coach's steps, the guide, and the questions.
(function (root) {
  const SOD = root.SOD;

  // One entry per wave. Steps are checked live by coach.js.
  //   have:     [kind, how many], at: suggested spots
  //   wire:     [from, to], each: 'from' = every sender needs one, 'to' = every receiver needs one
  //   capacity: [kind, total per second]
  SOD.COACH = [
    {
      idea: 'A request needs a full path', guide: 'requests',
      teach: 'Opening a page sends a request. An app server works out the answer, and a database remembers things permanently. If either is missing, the user gets an error.',
      steps: [
        { have: ['app', 1], at: [[4, 3]], text: 'Place an app server', why: 'It runs your code. Every request needs one to work out the answer.' },
        { have: ['db', 1], at: [[9, 3]], text: 'Place a database', why: 'App servers forget everything when they restart. A database keeps it.' },
        { wire: ['users', 'app'], text: 'Drag from Users to the app server', why: 'This is the road requests travel along.' },
        { wire: ['app', 'db'], text: 'Drag from the app server to the database', why: 'Now the app can look things up and save them.' },
      ],
    },
    {
      idea: 'Serve files from nearby', guide: 'cdn',
      teach: 'Images are the same for everyone, so your app server should not waste effort on them. A CDN keeps copies close to users and hands them out for you.',
      steps: [
        { have: ['cdn', 1], at: [[1, 1]], text: 'Place a CDN', why: '70% of this wave is images. Your app server handles 14 requests a second, and 28 are coming.' },
        { wire: ['users', 'cdn'], text: 'Drag from Users to the CDN', why: 'Image requests will go here first.' },
        { wire: ['cdn', 'app'], text: 'Drag from the CDN to the app server', why: 'When the CDN lacks a file, it fetches it from your app.' },
      ],
    },
    {
      idea: 'Remember answers you give often', guide: 'cache',
      teach: 'Everyone is reading the same few posts. Looking them up in the database each time is slow, repeated work. A cache keeps recent answers in fast memory.',
      steps: [
        { have: ['cache', 1], at: [[7, 2]], text: 'Place a cache', why: 'It answers repeat reads itself, so the database never sees them.' },
        { wire: ['app', 'cache'], text: 'Drag from the app server to the cache', why: 'The app will now check the cache before the database.' },
        { wire: ['cache', 'db'], text: 'Drag from the cache to the database', why: 'The first time something is asked for, the cache has to go and get it. That is called a miss.' },
        { capacity: ['app', 40], text: 'Upgrade the app server to 40/s', why: 'Reads still pass through your app. A bigger machine is called vertical scaling.' },
      ],
    },
    {
      idea: 'Never depend on one machine', guide: 'spof',
      teach: 'One server will die during this wave. If it is your only one, the whole site goes with it. Run two, with a load balancer that notices which are healthy.',
      steps: [
        { have: ['lb', 1], at: [[2, 3]], text: 'Place a load balancer', why: 'It checks which servers are alive and only sends requests to those.' },
        { have: ['app', 2], at: [[4, 3], [4, 5]], text: 'Place a second app server', why: 'When one dies, the other carries on. More machines is called horizontal scaling.' },
        { wire: ['users', 'lb'], text: 'Drag from Users to the load balancer', why: 'Users will prefer the balancer over the old direct wire.' },
        { wire: ['cdn', 'lb'], text: 'Drag from the CDN to the load balancer', why: 'The CDN needs a safe route to your servers too.' },
        { wire: ['lb', 'app'], each: 'to', text: 'Wire the load balancer to both app servers', why: 'It can only share work between servers it is connected to.' },
        { wire: ['app', 'cache'], text: 'Wire both app servers to the cache', why: 'Any server might get any request, so they all need the same connections.' },
        { wire: ['app', 'db'], text: 'Wire both app servers to the database', why: 'Writes skip the cache and go straight to the database.' },
        { capacity: ['app', 64], text: 'Upgrade the new server, to 64/s in total', why: 'A spare only helps if it is big enough to carry the load alone for a while.' },
      ],
    },
    {
      idea: 'Let work wait in line', guide: 'queue',
      teach: 'Orders arrive in sharp bursts, and each must be saved. The database cannot go faster, but the work can wait. A queue takes orders instantly and feeds them in steadily.',
      steps: [
        { have: ['queue', 1], at: [[7, 5]], text: 'Place a message queue', why: 'The bursts bring over 30 writes a second. Your database can save about 12.' },
        { wire: ['app', 'queue'], text: 'Wire every app server to the queue', why: 'They hand over the order and move on without waiting.' },
        { wire: ['queue', 'db'], text: 'Drag from the queue to the database', why: 'The queue releases orders only as fast as the database can save them.' },
        { capacity: ['db', 30], text: 'Upgrade the database to 30/s', why: 'The faster it saves, the sooner the line clears before the next burst.' },
      ],
    },
    {
      idea: 'Survive an empty cache', guide: 'replica',
      teach: 'The cache will be emptied mid-wave. Suddenly every read lands on the database at once, which is called a stampede. A read replica is a second copy that shares that load.',
      steps: [
        { have: ['replica', 1], at: [[10, 1]], text: 'Place a read replica', why: 'It holds a copy of the data and answers reads, so the database can focus on writes.' },
        { wire: ['cache', 'replica'], text: 'Drag from the cache to the replica', why: 'Cache misses will now go to the copy instead of the main database.' },
      ],
    },
    {
      idea: 'Some reads never repeat', guide: 'cache-hits',
      teach: 'A bot is reading every page once. The cache keeps missing, because it has never seen these pages before. Only real reading power behind it helps.',
      steps: [
        { have: ['replica', 2], at: [[10, 1], [11, 2]], text: 'Place a second replica', why: 'Each copy adds more reading power. Watch the cache hit rate drop this wave.' },
        { wire: ['cache', 'replica'], each: 'to', text: 'Wire the cache to both replicas', why: 'It will take turns between them.' },
        { capacity: ['app', 78], text: 'Grow app servers to 78/s in total', why: 'Little of this wave is images, so nearly everything reaches your app.' },
      ],
    },
    {
      idea: 'Plan for the database to fail', guide: 'failover',
      teach: 'Your main database will go down. Replicas keep answering reads, and the queue holds writes until it returns. You built both already, so now you find out if they work.',
      steps: [
        { wire: ['app', 'queue'], text: 'Check every app server reaches the queue', why: 'A server without the queue would lose writes during the outage.' },
        { capacity: ['db', 50], text: 'Upgrade the database to 50/s', why: 'When it returns, it must save new writes and clear the backlog too.' },
      ],
    },
    {
      idea: 'Pay for the peak', guide: 'scaling',
      teach: 'Traffic swings between quiet and huge. You need enough for the busiest moment, but you pay upkeep all the time. Real companies add and remove servers through the day.',
      steps: [
        { have: ['app', 3], at: [[4, 3], [4, 5], [4, 1]], text: 'Place a third app server', why: 'The other two are fully upgraded, so the only way left to grow is out.' },
        { wire: ['lb', 'app'], each: 'to', text: 'Wire it up like the others', why: 'Click the new server and choose Copy wires to do this in one go.' },
        { wire: ['app', 'cache'], text: 'Wire every app server to the cache', why: 'Copy wires does this for you.' },
        { wire: ['app', 'queue'], text: 'Wire every app server to the queue', why: 'Copy wires does this for you.' },
        { capacity: ['app', 100], text: 'Grow app servers to 100/s in total', why: 'The peak is 115 requests a second. The CDN takes about a third.' },
        { capacity: ['replica', 60], text: 'Grow replicas to 60/s in total', why: 'More users means more cache misses.' },
      ],
    },
    {
      idea: 'Everything fails at once', guide: 'layers',
      teach: 'A huge crowd, a dead server, an empty cache and a database outage. Each layer you built covers for the one behind it. Look for any part that has no backup.',
      steps: [
        { have: ['app', 4], at: [[4, 3], [4, 5], [4, 1], [4, 7]], text: 'Place a fourth app server', why: 'One will die mid-wave. You need enough left over to carry everyone.' },
        { wire: ['lb', 'app'], each: 'to', text: 'Wire it up like the others', why: 'Click the new server and choose Copy wires to do this in one go.' },
        { wire: ['app', 'cache'], text: 'Wire every app server to the cache', why: 'Copy wires does this for you.' },
        { wire: ['app', 'queue'], text: 'Wire every app server to the queue', why: 'Copy wires does this for you.' },
        { capacity: ['app', 140], text: 'Grow app servers to 140/s in total', why: 'About 85 a second will reach them, even with one server dead.' },
      ],
    },
  ];

  // The guide. Parts share a layout; ideas are short articles.
  SOD.GUIDE = {
    parts: {
      app: {
        plain: 'A computer that runs your code. It receives a request, works out what to do, and sends back an answer.',
        like: 'A cook in a kitchen. One cook can only make so many meals an hour.',
        when: 'Always. Nothing works without at least one.',
        breaks: 'When requests arrive faster than it can answer, they pile up. Waiting users give up, and eventually the server crashes.',
        real: 'Node.js, Django, Rails or Spring running on a cloud machine.',
        chain: ['users', 'app', 'db'],
      },
      db: {
        plain: 'Stores data permanently and finds it again. It is the one place that holds the truth.',
        like: 'The filing room. Everyone relies on it, and only so many people fit inside.',
        when: 'Any time something must still exist tomorrow: accounts, orders, posts.',
        breaks: 'It is usually the first bottleneck, because it is hard to split. Writes cost it more than reads.',
        real: 'PostgreSQL, MySQL, MongoDB.',
        chain: ['app', 'db'],
      },
      lb: {
        plain: 'Stands in front of your app servers and shares requests between them. It keeps checking which are healthy and avoids the rest.',
        like: 'The host at a restaurant, seating guests at whichever table has a free waiter.',
        when: 'As soon as you have more than one app server.',
        breaks: 'If you have only one, it is a single point of failure itself. Large sites run several.',
        real: 'NGINX, HAProxy, AWS Elastic Load Balancing.',
        chain: ['users', 'lb', 'app'],
      },
      cache: {
        plain: 'Keeps recent answers in fast memory. If the same question comes again, it replies without troubling the database.',
        like: 'A sticky note on your desk with the phone number you look up ten times a day.',
        when: 'Many people read the same things, and slightly old answers are acceptable.',
        breaks: 'It forgets everything on a restart. It also cannot help with questions nobody has asked before.',
        real: 'Redis, Memcached.',
        chain: ['app', 'cache', 'db'],
      },
      cdn: {
        plain: 'A network of machines around the world that keep copies of your files. Users get images and scripts from the nearest one.',
        like: 'Local shops stocking a product, so nobody has to drive to the factory.',
        when: 'You serve images, video, styles or scripts. In practice, almost every public site.',
        breaks: 'It cannot answer anything personal, like your inbox. Those requests pass through to your servers.',
        real: 'Cloudflare, Fastly, Amazon CloudFront.',
        chain: ['users', 'cdn', 'lb'],
      },
      queue: {
        plain: 'Accepts work immediately and holds it in line until something is ready to do it.',
        like: 'Order tickets on a rail in a kitchen. The waiter clips one up and leaves. The cook takes them in turn.',
        when: 'Work comes in bursts and does not have to finish this instant: orders, emails, video processing.',
        breaks: 'It buys time, not speed. If work always arrives faster than it is done, the line grows until it is full.',
        real: 'RabbitMQ, Apache Kafka, Amazon SQS.',
        chain: ['app', 'queue', 'db'],
      },
      replica: {
        plain: 'A live copy of your database that answers reads. All writes still go to the main one, called the primary.',
        like: 'Photocopies of a reference book. Many can read at once, but corrections go in the original.',
        when: 'You read far more than you write, and a cache alone is not enough.',
        breaks: 'It cannot take writes. In real systems it can also be a moment behind the primary, though this game leaves that out.',
        real: 'PostgreSQL streaming replication, Amazon RDS read replicas.',
        chain: ['cache', 'replica'],
      },
    },
    ideas: {
      requests: { title: 'The three kinds of request', body: [
        'Everything a user does becomes a request. This game has three kinds, each with its own shape.',
        '<b class="static">Static files</b> are images and scripts. They are the same for everyone, so they are the easiest to hand off.',
        '<b class="read">Reads</b> look something up, like opening a post. Copies can answer them, which is why caches and replicas work.',
        '<b class="write">Writes</b> change something, like placing an order. They must reach the main database, so they are the hardest to scale.',
      ] },
      load: { title: 'Load, queues and crashes', body: [
        'Every part can do a certain amount of work each second. That is its capacity. Load is how much of it you are using.',
        'When requests come in faster than that, the extra ones wait. Waiting makes everything slower, and users give up after 6 seconds here.',
        'A part that stays swamped will crash. Its traffic then lands on the others, which may crash too. Engineers call that a cascading failure.',
        'Aim to stay comfortably below 100%, so a small surprise does not tip you over.',
      ] },
      scaling: { title: 'Scaling up or scaling out', body: [
        '<b>Scaling up</b> (vertical) means a bigger machine. In this game, that is the Upgrade button. It is simple, but there is a limit, and it is still one machine that can fail.',
        '<b>Scaling out</b> (horizontal) means more machines. You need a load balancer to share the work, but you can keep going and survive losing one.',
        'You pay for capacity even when it sits idle. Real companies often add servers automatically at busy times and remove them later, called autoscaling.',
      ] },
      spof: { title: 'Single point of failure', body: [
        'A single point of failure is any part that takes the whole site down when it breaks.',
        'To find one, point at each part and ask: if this vanished right now, would users notice? If so, it needs a partner.',
        'Two app servers only help if something steers traffic away from the dead one. That is the load balancer\'s health check.',
      ] },
      'cache-hits': { title: 'Cache hits and misses', body: [
        'A <b>hit</b> means the cache had the answer. A <b>miss</b> means it had to ask the database.',
        'If 80% of reads are hits, the database sees only a fifth of them. At 90%, it sees half as many again.',
        'Hit rate depends on repetition. A viral post gives you a great one. A bot reading every page once gives you a terrible one.',
        'Entries also expire, after 10 seconds here, so answers do not become too old.',
      ] },
      failover: { title: 'When the database goes down', body: [
        'Reads and writes need different protection.',
        '<b>Reads</b> survive because replicas hold their own copy of the data.',
        '<b>Writes</b> need the primary. A queue holds them safely until it returns, and then works through the backlog.',
        'Real systems can also promote a replica to become the new primary. This game keeps it simpler: the database reboots.',
      ] },
      sharding: { title: 'More than one database', body: [
        'When one database cannot keep up with writes, you can split the data across several. For example, customers A to M on one and N to Z on another. This is called sharding.',
        'It is powerful but painful in real life, since questions that touch both halves become slow and awkward. Try a cache, replicas, a queue and a bigger machine first.',
        'In this game, wiring your queue to a second database splits the writes for you.',
      ] },
      layers: { title: 'Defence in layers', body: [
        'No part is perfectly reliable. Good systems assume each one will fail and arrange for something else to cover.',
        'The CDN shields the balancer, spare servers cover for a dead one, replicas cover for the cache, and the queue covers for the database.',
        'Engineers test this on purpose by breaking parts of their own systems. That is called chaos engineering.',
      ] },
      uptime: { title: 'Uptime budget', body: [
        'No site is up 100% of the time, so teams decide how much failure they can accept. That allowance is often called an error budget.',
        'Here, every dropped request uses some of yours. Dropping about 30% of a wave empties a full budget and ends the run.',
        'You win back 12% for each wave you survive.',
      ] },
    },
  };

  // One question per wave. The answer is an index into options.
  SOD.QUIZ = [
    { q: 'The app server restarts and loses its memory. Why are user accounts safe?', options: ['The load balancer keeps them', 'They are stored in the database', 'The user\'s browser sends them back'], answer: 1, why: 'App servers can come and go because the database holds anything that must last.' },
    { q: 'Which of these could a CDN serve without asking your app?', options: ['Your site\'s logo', 'Your private messages', 'A new order being placed'], answer: 0, why: 'The logo is the same for everyone. Messages are personal, and an order is a write.' },
    { q: 'What happens the first time someone asks a cache for a page?', options: ['It answers instantly', 'It returns an error', 'It misses and fetches from the database'], answer: 2, why: 'A cache only knows answers it has seen. The first request is a miss, and later ones are hits.' },
    { q: 'You have two app servers but no load balancer, and one dies. What happens?', options: ['About half of requests fail', 'Nothing, the other takes over', 'The dead one restarts instantly'], answer: 0, why: 'Without health checks, users keep being sent to the dead server.' },
    { q: 'Writes arrive faster than the database can save them, all day. Will a queue fix it?', options: ['Yes, queues make databases faster', 'No, the line grows until it is full', 'Yes, if you wire it to the cache'], answer: 1, why: 'A queue smooths out bursts. For constant overload you need more database capacity.' },
    { q: 'Why is an emptied cache dangerous?', options: ['Users lose their data', 'The cache stops accepting reads', 'Every read hits the database at once'], answer: 2, why: 'Nothing is lost, but the database suddenly faces all the traffic the cache was hiding.' },
    { q: 'A bot reads a million different pages once each. What helps most?', options: ['Read replicas', 'A bigger cache', 'A message queue'], answer: 0, why: 'Nothing repeats, so a cache keeps missing. Replicas add real reading power.' },
    { q: 'The main database is down. What can replicas still do?', options: ['Take new orders', 'Answer reads', 'Both of those'], answer: 1, why: 'Replicas hold a copy for reading. Writes must wait for the primary.' },
    { q: 'Which is an example of scaling out?', options: ['Moving to a machine with more memory', 'Deleting old data', 'Adding three more app servers'], answer: 2, why: 'Scaling out means more machines. A larger machine is scaling up.' },
  ];
})(globalThis);
