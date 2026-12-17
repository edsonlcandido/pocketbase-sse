/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("messages");
  collection.listRule = "@request.auth.id != ''";
  collection.viewRule = "@request.auth.id != ''";
  collection.createRule = "@request.auth.id != '' && user = @request.auth.id";
  const message = collection.fields.getByName("message");
  message.required = true;
  message.max = 2000;
  message.pattern = "[^\\s\\p{Z}\\x{0085}]";
  app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("messages");
  collection.listRule = null;
  collection.viewRule = null;
  collection.createRule = null;
  const message = collection.fields.getByName("message");
  message.required = false;
  message.max = 0;
  message.pattern = "";
  app.save(collection);
})
