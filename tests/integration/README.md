# Integration tests

These run the real app over HTTP against a real MySQL database.

```bash
TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=3306 \
TEST_DB_NAME=xses_test TEST_DB_USER=xses TEST_DB_PASSWORD='...' \
npm run test:integration
```

* Use a **dedicated, empty** database. The suite creates tables and test accounts.
* Without `TEST_DB_NAME` the suite is skipped (it never touches a production database by accident).
* The run creates `install.lock` temporarily if it is missing, and removes it afterwards.
