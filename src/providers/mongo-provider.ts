import mongoose from 'mongoose';
import type { W } from 'mongodb';
import { config } from '../config';

export class MongoProvider {
  public async connect(): Promise<void> {
    await mongoose.connect(config.mongoUri, {
      maxPoolSize: config.mongoPoolSize,
      writeConcern: { w: config.mongoWriteConcern as W },
      readPreference: config.mongoReadPreference,
    });
    console.log(`MongoDB connected [pool=${config.mongoPoolSize}]`);
  }

  public async disconnect(): Promise<void> {
    await mongoose.disconnect();
  }
}
