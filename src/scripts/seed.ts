import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { Library, User, Book } from '../models';

export async function seed(): Promise<void> {
  // Upsert libraries — idempotent, safe for concurrent instances
  const [libNY, libTLV] = await Promise.all([
    Library.findOneAndUpdate(
      { name: 'New York Public Library', location: 'New York, US' },
      { name: 'New York Public Library', location: 'New York, US' },
      { upsert: true, new: true }
    ),
    Library.findOneAndUpdate(
      { name: 'Tel Aviv Central Library', location: 'Tel Aviv, IL' },
      { name: 'Tel Aviv Central Library', location: 'Tel Aviv, IL' },
      { upsert: true, new: true }
    ),
  ]);

  const libNYId = libNY._id as Types.ObjectId;
  const libTLVId = libTLV._id as Types.ObjectId;

  // Upsert users with bcrypt-hashed passwords
  const [adminHash, aliceHash, bobHash] = await Promise.all([
    bcrypt.hash('password123', 10),
    bcrypt.hash('alice123', 10),
    bcrypt.hash('bob123', 10),
  ]);

  await Promise.all([
    User.findOneAndUpdate(
      { username: 'admin' },
      { username: 'admin', passwordHash: adminHash, country: 'US', libraries: [libNYId, libTLVId], role: 'admin' },
      { upsert: true, new: true }
    ),
    User.findOneAndUpdate(
      { username: 'alice' },
      { username: 'alice', passwordHash: aliceHash, country: 'US', libraries: [libNYId], role: 'user' },
      { upsert: true, new: true }
    ),
    User.findOneAndUpdate(
      { username: 'bob' },
      { username: 'bob', passwordHash: bobHash, country: 'IL', libraries: [libTLVId], role: 'user' },
      { upsert: true, new: true }
    ),
  ]);

  // Upsert books — spread across both libraries with varied countries, pages, dates
  const books = [
    {
      title: 'The Great American Novel',
      author: 'John Steinbeck',
      authorCountry: 'US',
      publishedDate: new Date('1952-09-19'),
      pages: 612,
      library: libNYId,
    },
    {
      title: 'Of Mice and Men',
      author: 'John Steinbeck',
      authorCountry: 'US',
      publishedDate: new Date('1937-02-26'),
      pages: 112,
      library: libNYId,
    },
    {
      title: 'Infinite Jest',
      author: 'David Foster Wallace',
      authorCountry: 'US',
      publishedDate: new Date('1996-02-01'),
      pages: 1079,
      library: libNYId,
    },
    {
      title: 'One Hundred Years of Solitude',
      author: 'Gabriel Garcia Marquez',
      authorCountry: 'CO',
      publishedDate: new Date('1967-05-30'),
      pages: 417,
      library: libNYId,
    },
    {
      title: 'The Trial',
      author: 'Franz Kafka',
      authorCountry: 'CZ',
      publishedDate: new Date('1925-04-26'),
      pages: 255,
      library: libNYId,
    },
    {
      title: 'To the Lighthouse',
      author: 'Virginia Woolf',
      authorCountry: 'GB',
      publishedDate: new Date('1927-05-05'),
      pages: 209,
      library: libNYId,
    },
    {
      title: 'Shantaram',
      author: 'Gregory David Roberts',
      authorCountry: 'AU',
      publishedDate: new Date('2003-09-01'),
      pages: 944,
      library: libTLVId,
    },
    {
      title: 'Start-Up Nation',
      author: 'Dan Senor',
      authorCountry: 'US',
      publishedDate: new Date('2009-11-11'),
      pages: 320,
      library: libTLVId,
    },
    {
      title: 'The Alchemist',
      author: 'Paulo Coelho',
      authorCountry: 'BR',
      publishedDate: new Date('1988-01-01'),
      pages: 197,
      library: libTLVId,
    },
    {
      title: 'The Kite Runner',
      author: 'Khaled Hosseini',
      authorCountry: 'AF',
      publishedDate: new Date('2003-05-29'),
      pages: 372,
      library: libTLVId,
    },
  ];

  await Promise.all(
    books.map((b) =>
      Book.findOneAndUpdate(
        { title: b.title, library: b.library },
        b,
        { upsert: true, new: true }
      )
    )
  );

  console.log('Seed completed');
}
