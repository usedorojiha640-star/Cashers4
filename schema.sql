CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  request_key TEXT UNIQUE NOT NULL,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','done','cancelled')),
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed TEXT,
  invite TEXT UNIQUE,
  offer TEXT NOT NULL DEFAULT '',
  publish INTEGER NOT NULL DEFAULT 0 CHECK (publish IN (0,1))
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  order_id TEXT UNIQUE REFERENCES orders(id),
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('sell','buy')),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','published','hidden')),
  reply TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS locations (
  city TEXT PRIMARY KEY COLLATE NOCASE,
  country TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL CHECK (currency IN ('USD','PLN','EUR','CNY')),
  additional_currencies TEXT NOT NULL DEFAULT '',
  meeting_options TEXT NOT NULL DEFAULT '',
  lat REAL,
  lon REAL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  conditions TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS intake (
  bucket TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket, window)
);

CREATE INDEX IF NOT EXISTS reviews_state_created ON reviews(state, created DESC);
CREATE INDEX IF NOT EXISTS orders_status_completed ON orders(status, completed DESC);
CREATE INDEX IF NOT EXISTS intake_window ON intake(window);

INSERT OR IGNORE INTO locations(city,country,aliases,currency,lat,lon) VALUES
  ('Варшава','Польша','Warszawa, Warsaw','PLN',52.23,21.01),
  ('Берлин','Германия','Berlin','EUR',52.52,13.40),
  ('Шанхай','Китай','Shanghai, 上海','CNY',31.23,121.47),
  ('Нью-Йорк','США','New York, NYC','USD',40.71,-74.00);
