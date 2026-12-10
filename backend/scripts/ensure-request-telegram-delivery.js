const db=require('../db');
db.query(require('../utils/requestTelegramDelivery').schemaSql)
 .then(()=>console.log('Request Telegram delivery journal ready'))
 .catch(error=>{console.error('Request Telegram journal migration failed:',error.code);process.exitCode=1;})
 .finally(()=>db.end());
