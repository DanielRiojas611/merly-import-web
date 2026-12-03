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
$db=null;
try {
 if(($_SERVER['REQUEST_METHOD']??'')!=='POST')respond(405,['ok'=>false,'code'=>'METHOD_NOT_ALLOWED']);
 $cfg=require '/home/usermerly/merly_private/merly_config_qa.php';
 $secret=$cfg['token']??''; $sent=$_SERVER['HTTP_X_MERLY_TOKEN']??'';
 if(!is_string($secret)||strlen($secret)<32||!hash_equals($secret,$sent))respond(401,['ok'=>false,'code'=>'UNAUTHORIZED']);
 if(($cfg['database']??'')!=='usermerly_gestion_qa')respond(503,['ok'=>false,'code'=>'WRONG_DATABASE']);
 if((int)($_SERVER['CONTENT_LENGTH']??0)>65536)respond(413,['ok'=>false,'code'=>'BODY_TOO_LARGE']);
 $raw=file_get_contents('php://input',false,null,0,65537);
 if(strlen($raw)>65536)respond(413,['ok'=>false,'code'=>'BODY_TOO_LARGE']);
 $b=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
 if(!is_array($b))respond(400,['ok'=>false,'code'=>'INVALID_REQUEST']);
 $action=$b['action']??'';
 if(!in_array($action,['list','get','history','active'],true))respond(400,['ok'=>false,'code'=>'INVALID_ACTION']);
 $id=$b['id']??null;
 if($action!=='list'&&!validId($id))respond(400,['ok'=>false,'code'=>'INVALID_ID']);
 mysqli_report(MYSQLI_REPORT_ERROR|MYSQLI_REPORT_STRICT);
 $db=new mysqli($cfg['host'],$cfg['username'],$cfg['password'],$cfg['database']);$db->set_charset('utf8mb4');$db->query("SET time_zone='+00:00'");
 $db->begin_transaction();
 if($action==='list'){$data=products($db);}
 elseif($action==='get'){$data=products($db,$id)[0]??null;}
 elseif($action==='history'){
 $data=rows(query($db,'SELECT id,product_id AS productId,action,actor,before_data AS beforeData,after_data AS afterData,created_at AS createdAt FROM product_audit_log WHERE product_id=? ORDER BY created_at DESC,id DESC LIMIT 30','s',[$id]));
 foreach($data as &$r){$r['id']=(int)$r['id'];foreach(['beforeData','afterData'] as $k){$r[$k]=$r[$k]===null?null:json_decode($r[$k],true,64,JSON_THROW_ON_ERROR);}$r['createdAt']=str_replace(' ','T',$r['createdAt']).'Z';}unset($r);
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
}catch(Throwable $e){if($db instanceof mysqli){try{$db->rollback();}catch(Throwable $ignored){}}error_log('Merly admin QA: '.get_class($e).' code '.$e->getCode());respond(503,['ok'=>false,'code'=>'SERVICE_UNAVAILABLE']);}
