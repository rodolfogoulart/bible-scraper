const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;

// Caminho para a pasta "processed"
const processedPath = path.join(__dirname, 'processed');

// Servir arquivos estáticos (HTML, CSS, JS)
app.use(express.static(__dirname));

// Endpoint para listar as pastas dentro de "processed"
app.get('/folders', (req, res) => {
    fs.readdir(processedPath, { withFileTypes: true }, (err, entries) => {
        if (err) {
            return res.status(500).json({ error: 'Erro ao ler a pasta' });
        }
        const folders = entries
            .filter(entry => entry.isDirectory())
            .map(folder => folder.name);
        res.json(folders);
    });
});

// Endpoint para listar os arquivos dentro de uma pasta específica
app.get('/files/:folderName', (req, res) => {
    const folderPath = path.join(processedPath, req.params.folderName);
    fs.readdir(folderPath, (err, files) => {
        if (err) {
            return res.status(500).json({ error: 'Erro ao ler os arquivos da pasta' });
        }
        res.json(files);
    });
});

// Endpoint para carregar o conteúdo de um capítulo
app.get('/chapter/:folderName/:fileName', (req, res) => {
    const filePath = path.join(processedPath, req.params.folderName, req.params.fileName);
    fs.readFile(filePath, 'utf8', (err, data) => {
        if (err) {
            return res.status(500).json({ error: 'Erro ao ler o arquivo' });
        }
        res.json(JSON.parse(data));
    });
});

// Iniciar o servidor
app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
});