CREATE TABLE "StyleArchive" (
  author TEXT NOT NULL,
  "messageId" INTEGER NOT NULL,
  title TEXT NOT NULL,
  topic TEXT NOT NULL,
  digest TEXT NOT NULL,
  PRIMARY KEY (author, "messageId"),
  UNIQUE (author, digest)
);
