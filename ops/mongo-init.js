try {
  rs.status();
} catch (error) {
  rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] });
}
while (rs.status().myState !== 1) sleep(1000);
print('FairQueue Mongo replica set is PRIMARY');
