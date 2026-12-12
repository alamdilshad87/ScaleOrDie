// Everything you would tune lives here: parts, wiring rules, waves and lesson text.
(function (root) {
  const SOD = (root.SOD = root.SOD || {});

  SOD.GRID = { cols: 14, rows: 8 };
  SOD.USERS_AT = { col: 0, row: 3 };

  SOD.RULES = {
    startCash: 420,
    wireSpeed: 7, // cells per second
    timeout: 6, // seconds before a waiting user gives up
    crashAfter: 3.5, // seconds with a nearly full queue
    rebootTime: 9,
    restartCost: 25,
    refund: 0.6,
    maxLevel: 3,
    levelBoost: 1.7, // capacity multiplier per level
    lossShare: 0.3, // dropping this share of one wave empties a full budget
    budgetRegen: 12, // restored after each survived wave
    brokeDrain: 2, // budget lost per second while upkeep is unpaid
    retryCash: 80, // emergency funding when retrying a lost wave
    retryBudget: 60,
    quizReward: 15,
    keyspace: 300, // number of distinct things users read
    pay: { static: 0.1, read: 0.24, write: 0.5 },
  };

  // capacity: work per second. queue: how many requests can wait. work: cost by request type.
  SOD.PARTS = {
    users: { name: 'Users', capacity: Infinity, queue: Infinity },
    cdn: {
      name: 'CDN', role: 'Serves images', cost: 100, upkeep: 0.7, capacity: 160, queue: 120,
      blurb: 'Serves static files near the user. Passes everything else through.',
    },
    lb: {
      name: 'Load balancer', role: 'Shares traffic', cost: 60, upkeep: 0.42, capacity: 130, queue: 120,
      blurb: 'Sends each request to the least busy app server and skips dead ones.',
    },
    app: {
      name: 'App server', role: 'Runs your code', cost: 80, upkeep: 0.7, capacity: 14, queue: 30,
      blurb: 'Runs your code. Every read and write passes through one.',
    },
    cache: {
      name: 'Cache', role: 'Fast answers', cost: 90, upkeep: 0.7, capacity: 100, queue: 90, entries: 80, ttl: 10,
      blurb: 'Answers repeat reads from memory. Misses go on to the database.',
    },
    queue: {
      name: 'Message queue', role: 'Holds writes', cost: 90, upkeep: 0.56, capacity: 100, queue: 320,
      blurb: 'Accepts writes instantly and feeds the database at a pace it can take.',
    },
    db: {
      name: 'Database', role: 'Saves the data', cost: 150, upkeep: 1.12, capacity: 18, queue: 36, work: { write: 1.5 },
      blurb: 'The only place writes are saved. Also answers reads.',
    },
    replica: {
      name: 'Read replica', role: 'Copy for reads', cost: 110, upkeep: 0.84, capacity: 24, queue: 40,
      blurb: 'A copy of the database that answers reads only.',
    },
  };
  SOD.PALETTE = ['app', 'db', 'lb', 'cache', 'cdn', 'queue', 'replica'];

  // Which parts each part may send requests to.
  SOD.LINKS = {
    users: ['cdn', 'lb', 'app'],
    cdn: ['lb', 'app'],
    lb: ['app'],
    app: ['cache', 'replica', 'db', 'queue'],
    cache: ['replica', 'db'],
    queue: ['db'],
    db: [],
    replica: [],
  };

  // Preferred next hop by request type, best first.
  SOD.ROUTES = {
    users: { static: ['cdn', 'lb', 'app'], read: ['lb', 'app', 'cdn'], write: ['lb', 'app', 'cdn'] },
    cdn: { static: ['lb', 'app'], read: ['lb', 'app'], write: ['lb', 'app'] },
    lb: { static: ['app'], read: ['app'], write: ['app'] },
    app: { static: [], read: ['cache', 'replica', 'db'], write: ['queue', 'db'] },
    cache: { read: ['replica', 'db'] },
    queue: { write: ['db'] },
    db: {},
    replica: {},
  };

  // rate: [second, requests per second] points, joined by straight lines.
  // skew: higher means more repeat reads. events fire at a given second.
  SOD.WAVES = [
    {
      name: 'Launch day', bonus: 90, skew: 4,
      brief: 'A trickle of early users. Get one working path from users to a database.',
      rate: [[0, 4], [10, 8], [25, 9]], mix: { static: 0.2, read: 0.6, write: 0.2 },
      lesson: 'Every request needs a complete path. Reads and writes both end at a database.',
    },
    {
      name: 'Cat pictures', bonus: 100, skew: 4,
      brief: 'Mostly images. Your app servers should not be the ones serving them.',
      rate: [[0, 9], [8, 26], [26, 28]], mix: { static: 0.7, read: 0.2, write: 0.1 },
      lesson: 'Static files never change per user, so a CDN can answer them before they reach you.',
    },
    {
      name: 'Front page', bonus: 190, skew: 5,
      brief: 'Everyone reads the same few posts, over and over.',
      rate: [[0, 12], [8, 32], [28, 34]], mix: { static: 0.2, read: 0.72, write: 0.08 },
      lesson: 'When reads repeat, a cache turns many database hits into one.',
    },
    {
      name: 'Dead server', bonus: 200, skew: 4,
      brief: 'Your busiest app server will die mid-wave.',
      rate: [[0, 20], [8, 36], [30, 38]], mix: { static: 0.3, read: 0.55, write: 0.15 },
      events: [{ at: 13, type: 'kill', kind: 'app', text: 'An app server just died' }],
      lesson: 'Machines fail. A load balancer with spare servers behind it makes that a non-event.',
    },
    {
      name: 'Flash sale', bonus: 130, skew: 4,
      brief: 'Three sharp bursts of orders. Writes cannot be cached.',
      rate: [[0, 14], [5, 14], [6, 58], [10, 58], [11, 14], [15, 14], [16, 62], [20, 62], [21, 14], [25, 14], [26, 66], [30, 66], [31, 12]],
      mix: { static: 0.15, read: 0.3, write: 0.55 },
      lesson: 'A queue absorbs a burst now and lets the database work through it later.',
    },
    {
      name: 'Cache wipe', bonus: 140, skew: 5,
      brief: 'Heavy reads, and every cache will be emptied partway through.',
      rate: [[0, 25], [8, 62], [32, 66]], mix: { static: 0.2, read: 0.7, write: 0.1 },
      events: [{ at: 14, type: 'wipe', text: 'All caches were just emptied' }, { at: 23, type: 'wipe', text: 'Caches emptied again' }],
      lesson: 'If you only survive with a warm cache, a restart will sink you. Keep headroom behind it.',
    },
    {
      name: 'The scraper', bonus: 150, skew: 1,
      brief: 'A bot reads every page once. Almost nothing repeats.',
      rate: [[0, 25], [8, 64], [32, 70]], mix: { static: 0.1, read: 0.8, write: 0.1 },
      lesson: 'A cache cannot help with reads that never repeat. Read replicas can.',
    },
    {
      name: 'Database failover', bonus: 160, skew: 4,
      brief: 'A primary database will go down mid-wave.',
      rate: [[0, 30], [8, 68], [34, 72]], mix: { static: 0.3, read: 0.5, write: 0.2 },
      events: [{ at: 14, type: 'kill', kind: 'db', text: 'A primary database just went down' }],
      lesson: 'Replicas keep reads alive and a queue holds writes until the primary is back.',
    },
    {
      name: 'Time zones', bonus: 170, skew: 4,
      brief: 'Traffic swings from quiet to huge and back as the world wakes up.',
      rate: [[0, 20], [6, 105], [11, 105], [16, 25], [22, 115], [27, 115], [32, 30], [36, 30]],
      mix: { static: 0.35, read: 0.47, write: 0.18 },
      lesson: 'You size for the peak and pay for it in the quiet hours. That tension never goes away.',
    },
    {
      name: 'Hug of death', bonus: 0, skew: 3,
      brief: 'Everything at once: a huge crowd, a dead server, wiped caches and a database outage.',
      rate: [[0, 40], [8, 110], [26, 125], [40, 130]], mix: { static: 0.35, read: 0.47, write: 0.18 },
      events: [
        { at: 11, type: 'kill', kind: 'app', text: 'An app server just died' },
        { at: 19, type: 'wipe', text: 'All caches were just emptied' },
        { at: 28, type: 'kill', kind: 'db', text: 'A primary database just went down' },
      ],
      lesson: 'Resilience is layers: each part covers for the failure of the one behind it.',
    },
  ];

  // Postmortem advice. The most specific key wins: kind.reason.type, kind.reason, then reason.
  SOD.ADVICE = {
    'users.no-route': 'Users had nothing to connect to. Drag from Users to a load balancer or an app server.',
    'users.dead': 'Users were wired straight to a part that was down. Put a load balancer in front, since it checks health and skips dead servers.',
    'cdn.no-route': 'The CDN had nowhere to pass requests it could not answer. Wire it to a load balancer or app server.',
    'lb.no-route': 'The load balancer had no healthy app server left. Add more servers so one failure leaves spares.',
    'app.no-route.read': 'App servers had no healthy place to read from. Wire them to a database, or add replicas so reads survive an outage.',
    'app.no-route.write': 'App servers had no healthy place to save writes. Replicas cannot take them. Wire in a database, with a queue in front to ride out an outage.',
    'cache.no-route': 'The cache had no healthy database behind it for misses. Wire it to a database or a replica.',
    'app.dead': 'A server failed with requests already on their way to it. A few losses like this are normal. Spare servers keep it to a few.',
    'db.dead': 'The database failed with work still waiting inside it. A queue in front holds writes, and replicas keep reads away from it.',
    'app.load.static': 'App servers were busy serving static files. Put a CDN between users and your app.',
    'app.load': 'App servers ran out of capacity. Add more behind a load balancer (horizontal scaling) or upgrade them (vertical scaling).',
    'db.load.read': 'The database was swamped by reads. Add a cache for repeat reads and replicas for the rest.',
    'db.load.write': 'The database could not keep up with writes. Put a queue in front to smooth bursts, then upgrade it or add a second one (sharding).',
    'replica.load': 'Read replicas were saturated. Add another, or put a cache in front to absorb repeats.',
    'queue.load': 'The queue filled up: writes arrived faster than the database could drain them for too long. Queues buy time, not capacity. Upgrade or add a database.',
    'lb.load': 'The load balancer itself was the bottleneck. Upgrade it or wire users to a second one.',
    'cdn.load': 'The CDN was saturated. Upgrade it or add another.',
    'cache.load': 'The cache was saturated. Upgrade it or add another.',
    sold: 'Requests were lost when you removed a part that was still working. Drain traffic away before removing it.',
    dead: 'Requests reached a part that was already down. Give that step a healthy alternative.',
  };
})(globalThis);
