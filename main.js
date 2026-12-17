const express = require('express');
const app = express();
const PORT = 3000;

app.use(express.static('.'));

app.get('/', (req, res) => {
  res.send('<h1>ni*er</h1>');
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
