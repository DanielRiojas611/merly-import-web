<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
function respond(int $status,array $body): never { http_response_code($status); echo json_encode($body,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR); exit; }
function query(mysqli $db,string $sql,string $types='',array $args=[]): mysqli_stmt {
 $s=$db->prepare($sql); if($types!=='') $s->bind_param($types,...$args); $s->execute(); return $s;
}
function rows(mysqli_stmt $s): array {return $s->get_result()->fetch_all(MYSQLI_ASSOC);}
function products(mysqli $db,?string $id=null,bool $lock=false): array {
 $sql='SELECT * FROM products'.($id===null?'':' WHERE id=?').' ORDER BY sort_order,brand,name,id'.($lock?' FOR UPDATE':'');
 $ps=rows(query($db,$sql,$id===null?'':'s',$id===null?[]:[$id]));
 $ts=rows(query($db,'SELECT product_id,min_quantity,unit_price FROM product_price_tiers'.($id===null?'':' WHERE product_id=?').' ORDER BY product_id,min_quantity',$id===null?'':'s',$id===null?[]:[$id]));
 $tiers=[]; foreach($ts as $t){$tiers[$t['product_id']][]=['min'=>(int)$t['min_quantity'],'price'=>(float)$t['unit_price']];}
 return array_map(static fn($p)=>['id'=>$p['id'],'brand'=>$p['brand'],'name'=>$p['name'],'description'=>$p['description'],'presentation'=>$p['presentation'],'category'=>$p['category'],'ownBrand'=>(bool)$p['own_brand'],'imageUrl'=>$p['image_url'],'imageStatus'=>$p['image_status'],'salesUnit'=>$p['sales_unit'],'quoteOnly'=>(bool)$p['quote_only'],'badge'=>$p['badge'],'isActive'=>(bool)$p['is_active'],'isFeatured'=>(bool)$p['is_featured'],'sortOrder'=>(int)$p['sort_order'],'internalReview'=>$p['internal_note'],'tiers'=>$tiers[$p['id']]??[]],$ps);
}
function validId($v): bool {return is_string($v)&&preg_match('/^[a-z0-9][a-z0-9._-]{0,119}$/D',$v)===1;}
function saveProductSnapshot(mysqli $db, string $id, array $snapshot, bool $exists): array {
 // Historical audit records remain unchanged; resolve migrated assets on restore.
 $image=$snapshot['imageUrl']??null;
 if(is_string($image)&&str_contains($image,'.blob.vercel-storage.com/')){
  $manifest=json_decode(file_get_contents('/home/usermerly/merly_private/images_qa_manifest.json'),true,512,JSON_THROW_ON_ERROR);
  $item=$manifest[$image]??null;
  $local=$item['local']??'';
  if(!preg_match('~^/products/migrated/[a-f0-9]{64}\.(jpg|png|webp|gif|avif)$~D',$local))throw new InvalidArgumentException('IMAGE_MIGRATION_REQUIRED');
  $file='/home/usermerly/merly-apps/merly-qa/public'.$local;
  if(!is_file($file)||hash_file('sha256',$file)!==($item['sha256']??null))throw new InvalidArgumentException('IMAGE_INTEGRITY_FAILED');
  $snapshot['imageUrl']=$local;
 }

 if (!is_array($snapshot['tiers'] ?? null)) throw new InvalidArgumentException('INVALID_SNAPSHOT');
 $fields = [
  'brand' => ['brand', 's'], 'name' => ['name', 's'], 'description' => ['description', 's'],
  'presentation' => ['presentation', 's'], 'category' => ['category', 's'],
  'ownBrand' => ['own_brand', 'b'], 'imageUrl' => ['image_url', 's'],
  'imageStatus' => ['image_status', 's'], 'salesUnit' => ['sales_unit', 's'],
  'quoteOnly' => ['quote_only', 'b'], 'badge' => ['badge', 'n'],
  'isActive' => ['is_active', 'b'], 'isFeatured' => ['is_featured', 'b'],
  'sortOrder' => ['sort_order', 'i'], 'internalReview' => ['internal_note', 'n'],
 ];
 $assignments = [];
 $values = [];
 $types = '';
 foreach ($fields as $key => [$column, $type]) {
  $value = $snapshot[$key] ?? null;
  $valid = match ($type) {
   's' => is_string($value),
   'n' => array_key_exists($key, $snapshot) && ($value === null || is_string($value)),
   'b' => is_bool($value),
   'i' => is_int($value),
  };
  if (!$valid) throw new InvalidArgumentException('INVALID_SNAPSHOT');
  $assignments[] = "$column=?";
  $values[] = $type === 'b' ? (int)$value : $value;
  $types .= in_array($type, ['b', 'i'], true) ? 'i' : 's';
 }

 $tiers = [];
 foreach ($snapshot['tiers'] as $tier) {
  $minimum = $tier['min'] ?? null;
  $price = $tier['price'] ?? null;
  if (!is_int($minimum) || $minimum < 1 || $minimum > 2147483647 || isset($tiers[$minimum])
      || !(is_int($price) || is_float($price)) || !is_finite((float)$price) || $price < 0 || $price > 9999999999.99) {
   throw new InvalidArgumentException('INVALID_SNAPSHOT');
  }
  $tiers[$minimum] = number_format($price, 2, '.', '');
 }

 $assignments = implode(',', $assignments);
 if (!$exists) {
  query($db, "INSERT INTO products SET id=?, $assignments", 's'.$types, [$id, ...$values]);
 } else {
  query($db, "UPDATE products SET $assignments, updated_at=UTC_TIMESTAMP(6) WHERE id=?", $types.'s', [...$values, $id]);
 }
 query($db, 'DELETE FROM product_price_tiers WHERE product_id=?', 's', [$id]);
 foreach ($tiers as $minimum => $price) {
  query($db, 'INSERT INTO product_price_tiers(product_id,min_quantity,unit_price) VALUES(?,?,?)', 'sis', [$id, $minimum, $price]);
 }
 $after = products($db, $id)[0];
 return $after;
}

function draftOperation(mysqli $db, string $action, array $request): array {
 if ($action === 'draftList') {
  $drafts = rows(query($db, 'SELECT id,payload,source,batch_id AS batchId,updated_at AS updatedAt FROM product_drafts ORDER BY updated_at DESC,id'));
  foreach ($drafts as &$draft) {
   $draft['payload'] = json_decode($draft['payload'], true, 64, JSON_THROW_ON_ERROR);
   $draft['updatedAt'] = str_replace(' ', 'T', $draft['updatedAt']).'Z';
  }
  unset($draft);
  return $drafts;
 }
 if ($action === 'draftDelete') {
  query($db, 'DELETE FROM product_drafts WHERE id=?', 's', [$request['id']]);
  return [];
 }
 if ($action === 'draftUpsert') {
  $items = $request['drafts'] ?? null;
  $source = $request['source'] ?? null;
  $batch = $request['batchId'] ?? null;
  if (!is_array($items) || !array_is_list($items) || count($items) > 500
      || !is_string($source) || trim($source) === '' || strlen($source) > 160
      || ($batch !== null && (!is_string($batch) || strlen($batch) > 400))) {
   throw new InvalidArgumentException('INVALID_DRAFT_BATCH');
  }
  $drafts = [];
  foreach ($items as $payload) {
   $id = $payload['id'] ?? null;
   if (!validId($id) || isset($drafts[$id])) throw new InvalidArgumentException('INVALID_DRAFT_BATCH');
   $drafts[$id] = json_encode($payload, JSON_THROW_ON_ERROR);
  }
  ksort($drafts, SORT_STRING);
  foreach ($drafts as $id => $payload) {
   query($db, 'INSERT INTO product_drafts(id,payload,source,batch_id) VALUES(?,?,?,?)
    ON DUPLICATE KEY UPDATE payload=VALUES(payload),source=VALUES(source),batch_id=VALUES(batch_id),updated_at=UTC_TIMESTAMP(6)',
    'ssss', [(string)$id, $payload, $source, $batch]);
  }
  return [];
 }

 $ids = $request['ids'] ?? null;
 $actor = $request['actor'] ?? null;
 if (!is_array($ids) || !array_is_list($ids) || count($ids) > 500
     || !is_string($actor) || trim($actor) === '' || strlen($actor) > 200) {
  throw new InvalidArgumentException('INVALID_DRAFT_SELECTION');
 }
 foreach ($ids as $id) if (!validId($id)) throw new InvalidArgumentException('INVALID_DRAFT_SELECTION');
 $ids = array_unique($ids);
 sort($ids, SORT_STRING);
 $published = [];
 foreach ($ids as $id) {
  $draft = rows(query($db, 'SELECT payload FROM product_drafts WHERE id=? FOR UPDATE', 's', [$id]))[0] ?? null;
  if ($draft === null) continue;
  $snapshot = json_decode($draft['payload'], true, 64, JSON_THROW_ON_ERROR);
  if (!is_array($snapshot)) throw new InvalidArgumentException('INVALID_SNAPSHOT');
  $snapshot += ['description'=>'', 'imageUrl'=>'', 'imageStatus'=>'pending', 'salesUnit'=>'otro',
    'ownBrand'=>false, 'quoteOnly'=>true, 'badge'=>null, 'isActive'=>true, 'isFeatured'=>false,
    'sortOrder'=>0, 'internalReview'=>null, 'tiers'=>[]];
  $before = products($db, $id, true)[0] ?? null;
  $after = saveProductSnapshot($db, $id, $snapshot, $before !== null);
  query($db, 'INSERT INTO product_audit_log(product_id,action,actor,before_data,after_data) VALUES(?,?,?,?,?)', 'sssss',
   [$id, $before === null ? 'publish-create' : 'publish-update', $actor,
    $before === null ? null : json_encode($before, JSON_THROW_ON_ERROR), json_encode($after, JSON_THROW_ON_ERROR)]);
  query($db, 'DELETE FROM product_drafts WHERE id=?', 's', [$id]);
  $published[] = ['id' => $id];
 }
 return $published;
}

function restoreProduct(mysqli $db, string $id, array $request): array {
 $auditId = $request['auditId'] ?? null;
 $actor = $request['actor'] ?? null;
 if (!is_int($auditId) || $auditId < 1 || !is_string($actor) || trim($actor) === '' || strlen($actor) > 200) {
  throw new InvalidArgumentException('INVALID_INPUT');
 }

 // Use the same product lock as the activation action.
 $before = products($db, $id, true)[0] ?? null;
 $audit = rows(query($db, 'SELECT after_data FROM product_audit_log WHERE id=? AND product_id=?', 'is', [$auditId, $id]));
 if (!isset($audit[0]['after_data'])) {
  $db->rollback();
  respond(404, ['ok' => false, 'code' => 'AUDIT_SNAPSHOT_NOT_FOUND']);
 }
 $snapshot = json_decode($audit[0]['after_data'], true, 64, JSON_THROW_ON_ERROR);
 if (!is_array($snapshot) || ($snapshot['id'] ?? null) !== $id || !is_array($snapshot['tiers'] ?? null)) {
  throw new InvalidArgumentException('INVALID_SNAPSHOT');
 }

 $after = saveProductSnapshot($db, $id, $snapshot, $before !== null);
 query($db, 'INSERT INTO product_audit_log(product_id,action,actor,before_data,after_data) VALUES(?,?,?,?,?)', 'sssss', [
  $id, 'restore', $actor, $before === null ? null : json_encode($before, JSON_THROW_ON_ERROR),
  json_encode($after, JSON_THROW_ON_ERROR),
 ]);
 return $after;
}
function siteRead(mysqli $db): array {
 $banners=rows(query($db,"SELECT id,kicker,title,body,cta_label AS ctaLabel,cta_href AS ctaHref,theme,COALESCE(image_url,'') AS imageUrl,COALESCE(mobile_image_url,'') AS mobileImageUrl,is_active AS isActive,sort_order AS sortOrder FROM banners ORDER BY sort_order,id"));
 foreach($banners as &$b){$b['isActive']=(bool)$b['isActive'];$b['sortOrder']=(int)$b['sortOrder'];}unset($b);
 $setting=rows(query($db,'SELECT value FROM site_settings WHERE `key`=?','s',['homepage_content']))[0]??null;
 return ['banners'=>$banners,'settings'=>$setting===null?null:json_decode($setting['value'],true,64,JSON_THROW_ON_ERROR)];
}
$db=null;
try {
 if(($_SERVER['REQUEST_METHOD']??'')!=='POST')respond(405,['ok'=>false,'code'=>'METHOD_NOT_ALLOWED']);
 $cfg=require '/home/usermerly/merly_private/merly_config_qa.php';
 $secret=$cfg['token']??''; $sent=$_SERVER['HTTP_X_MERLY_TOKEN']??'';
 if(!is_string($secret)||strlen($secret)<32||!hash_equals($secret,$sent))respond(401,['ok'=>false,'code'=>'UNAUTHORIZED']);
 if(($cfg['database']??'')!=='usermerly_gestion_qa')respond(503,['ok'=>false,'code'=>'WRONG_DATABASE']);
 if((int)($_SERVER['CONTENT_LENGTH']??0)>6000000)respond(413,['ok'=>false,'code'=>'BODY_TOO_LARGE']);
 $raw=file_get_contents('php://input',false,null,0,6000001);
 if(strlen($raw)>6000000)respond(413,['ok'=>false,'code'=>'BODY_TOO_LARGE']);
 $b=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
 if(!is_array($b))respond(400,['ok'=>false,'code'=>'INVALID_REQUEST']);
 $action=$b['action']??'';
 if(!in_array($action,['list','get','history','active','restore','draftList','draftUpsert','draftDelete','draftPublish','siteRead'],true))respond(400,['ok'=>false,'code'=>'INVALID_ACTION']);
 $id=$b['id']??null;
 if(in_array($action,['get','history','active','restore','draftDelete'],true)&&!validId($id))respond(400,['ok'=>false,'code'=>'INVALID_ID']);
 mysqli_report(MYSQLI_REPORT_ERROR|MYSQLI_REPORT_STRICT);
 $db=new mysqli($cfg['host'],$cfg['username'],$cfg['password'],$cfg['database']);$db->set_charset('utf8mb4');$db->query("SET time_zone='+00:00'");
 $db->begin_transaction();
 if(str_starts_with($action,'draft')){$data=draftOperation($db,$action,$b);}
 elseif($action==='siteRead'){$data=siteRead($db);}
 elseif($action==='list'){$data=products($db);}
 elseif($action==='get'){$data=products($db,$id)[0]??null;}
 elseif($action==='history'){
 $data=rows(query($db,'SELECT id,product_id AS productId,action,actor,before_data AS beforeData,after_data AS afterData,created_at AS createdAt FROM product_audit_log WHERE product_id=? ORDER BY created_at DESC,id DESC LIMIT 30','s',[$id]));
 foreach($data as &$r){$r['id']=(int)$r['id'];foreach(['beforeData','afterData'] as $k){$r[$k]=$r[$k]===null?null:json_decode($r[$k],true,64,JSON_THROW_ON_ERROR);}$r['createdAt']=str_replace(' ','T',$r['createdAt']).'Z';}unset($r);
 }elseif($action==='restore'){
 $data=restoreProduct($db,$id,$b);
 }else{
 $actor=$b['actor']??'';$active=$b['isActive']??null;
 if(!is_bool($active)||!is_string($actor)||trim($actor)===''||strlen($actor)>200){$db->rollback();respond(400,['ok'=>false,'code'=>'INVALID_INPUT']);}
 $before=products($db,$id,true)[0]??null;
 if(!$before){$db->rollback();respond(404,['ok'=>false,'code'=>'PRODUCT_NOT_FOUND']);}
 if($before['isActive']!==$active){
 query($db,'UPDATE products SET is_active=?,updated_at=UTC_TIMESTAMP(6) WHERE id=?','is',[(int)$active,$id]);
 $after=products($db,$id)[0];
 query($db,'INSERT INTO product_audit_log(product_id,action,actor,before_data,after_data) VALUES(?,?,?,?,?)','sssss',[$id,$active?'activate':'deactivate',$actor,json_encode($before,JSON_THROW_ON_ERROR),json_encode($after,JSON_THROW_ON_ERROR)]);
 }
 $data=true;
 }
 $db->commit();respond(200,['ok'=>true,'environment'=>'qa','storage'=>'mariadb','data'=>$data]);
}catch(InvalidArgumentException $e){
 if($db instanceof mysqli){try{$db->rollback();}catch(Throwable $ignored){}}
 respond(400,['ok'=>false,'code'=>$e->getMessage()]);
}catch(Throwable $e){if($db instanceof mysqli){try{$db->rollback();}catch(Throwable $ignored){}}error_log('Merly admin QA: '.get_class($e).' code '.$e->getCode());respond(503,['ok'=>false,'code'=>'SERVICE_UNAVAILABLE']);}
